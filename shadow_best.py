"""Shadow X ("shadow-best-v1"): the best combination from the GB-25..27 walk-forward tests. Admin-only, never touches the live lock.

    proj = scout projection (e["shadow_s"]["proj"])
           x (1 + sum w_i * z_i)          C factors, ridge fit per stat on settled history from earlier CT days only:
                                            oppadj  = log(opponent-adjusted KPR / plain KPR), last 60 maps, half-life 30
                                            oppgive = log(kills per round the opponent gives up / league)
                                            rating  = z of his mean Rating over his last 30 maps (needs 6)
                                            kast    = z of his mean KAST over the same maps
                                            mkt     = match-winner chance for his team - 0.5 (lock.mo, only if priced before the start)
           + 5-day bias * line            mean (actual - scout proj) / line per stat and period over the last 5 settled CT days
    pick  = residual over/under probabilities at the lock line (grader.residual_probs), then the soft-opponent rule
            (single props only, online matches: Under -> Over when the opponent gives up >= 1.6% more than the
            opponents he usually faces). A raw (non-soft) Over is kept only when P(over) >= 0.53 and a market
            win chance was priced before the start; otherwise the pick flips back to Under.
    grade = side-based letters from residual P(pick) on the chosen side, cuts set on Nov 24-30:
            Overs are A / B / C (A is P(over) >= 0.56, B is P(over) >= 0.53, C is other Overs).
            Unders are F / D (F is P(under) >= 0.62, D is other Unders).
            Soft-flip Overs stay Overs and are graded C (their residual P(over) is below 0.53).
            The EDGE / NO EDGE tier is unchanged: EDGE when P(pick) >= 0.53
            (a soft-flip Over is C and NO EDGE).

Market odds are the ones saved on the lock (fetch_lines.match_odds_for at lock time). Settings: shadow_best_params.json.
`python shadow_best.py` prints the walk-forward record from lines_history.json (each day fit on earlier days only).
"""
import datetime, json, math
from zoneinfo import ZoneInfo

from grader import residual_probs, break_even, period_of, tn

MODEL = "shadow-best-v1"
PARAMS_FILE = "shadow_best_params.json"
CT = ZoneInfo("America/Chicago")
DEF = {"feats": ["oppadj", "oppgive", "rating", "kast", "mkt"], "ridge_lambda": 50.0, "min_rows_per_stat": 200,
       "target_clip": [-0.8, 2.0], "bias_days": 5, "bias_min_rows": 30, "soft_opp_x_min": 0.0162, "edge_p_min": 0.53,
       "soft_opp_ev": "online", "over_p_min": 0.53, "over_require_mkt": True,
       "soft_opp_letter": "C", "train_since": "2026-11-24",
       "grade_scale_over": [[0.56, "A"], [0.53, "B"], [0.0, "C"]],
       "grade_scale_under": [[0.62, "F"], [0.0, "D"]]}

# Side-based letters. Cuts set on Nov 24-30 CT (Maps 1-2). First match wins.
# Overs: A if P(over) >= 0.56, B if P(over) >= 0.53 (Underdog break-even), else C.
# Unders: F if P(under) >= 0.62, else D.
GRADE_SCALE_OVER = ((0.56, "A"), (0.53, "B"), (0.0, "C"))
GRADE_SCALE_UNDER = ((0.62, "F"), (0.0, "D"))
SOFT_OPP_LETTER = "C"


def load_params(path=PARAMS_FILE):
    try:
        return dict(DEF, **json.load(open(path, encoding="utf-8")))
    except Exception:
        return dict(DEF)


def letter_from_p(p_pick, pick="OVER", over=None, under=None):
    """Letter from residual P(pick) on the chosen side. Overs are A/B/C; Unders are F/D."""
    if str(pick or "").upper() == "UNDER":
        scale = under if under is not None else GRADE_SCALE_UNDER
        default = "D"
    else:
        scale = over if over is not None else GRADE_SCALE_OVER
        default = "C"
    try:
        p = float(p_pick)
    except (TypeError, ValueError):
        return default
    for row in scale:
        lo, letter = row[0], row[1]
        if p >= float(lo):
            return letter
    return default


def ct_day(s):
    t = datetime.datetime.fromisoformat(str(s).replace("Z", "+00:00"))
    if t.tzinfo is None:
        t = t.replace(tzinfo=datetime.timezone.utc)
    return t.astimezone(CT).date().isoformat()


def stat_of(e):
    s = str(e.get("stat", "")).lower()
    return "hs" if "head" in s else "kills" if "kill" in s else None


def names_of(e):
    return [x.strip() for x in str(e.get("player") or "").split("+") if x.strip()]


def mkt_of(e):
    """Lock match-winner chance for this player's team - 0.5; None when missing or priced after the start."""
    mo = (e.get("lock") or {}).get("mo") or {}
    if not mo.get("p"):
        return None
    at = mo.get("at") or ""
    if at and at[:19] > str(e.get("start") or "")[:19].replace(".000", ""):
        return None
    try:
        return float(mo["p"][0]) - 0.5
    except Exception:
        return None


def _mean(v):
    return sum(v) / len(v) if v else None


def _sd(v):
    m = _mean(v)
    return math.sqrt(sum((x - m) ** 2 for x in v) / len(v)) if v else None


def _solve(A, b):
    """Gauss-Jordan solve for a small square system (no numpy needed in production)."""
    n = len(A)
    M = [list(A[i]) + [b[i]] for i in range(n)]
    for c in range(n):
        piv = max(range(c, n), key=lambda r: abs(M[r][c]))
        M[c], M[piv] = M[piv], M[c]
        if abs(M[c][c]) < 1e-12:
            continue
        for r in range(n):
            if r != c:
                f = M[r][c] / M[c][c]
                M[r] = [x - f * y for x, y in zip(M[r], M[c])]
    return [M[i][n] / M[i][i] if abs(M[i][i]) > 1e-12 else 0.0 for i in range(n)]


def ridge_fit(rows, feats, lam, clip):
    """Standardised features (missing -> 0 after standardising), ridge on clip(act/base - 1), centred target."""
    X = [[r["feat"].get(k) for k in feats] for r in rows]
    mu, sd = [], []
    for j in range(len(feats)):
        v = [x[j] for x in X if x[j] is not None]
        m, s = _mean(v), _sd(v)
        mu.append(0.0 if m is None else m)
        sd.append(1.0 if not s else s + 1e-9)
    Z = [[0.0 if x[j] is None else (x[j] - mu[j]) / sd[j] for j in range(len(feats))] for x in X]
    y = [min(clip[1], max(clip[0], r["act"] / r["base"] - 1)) for r in rows]
    ym = _mean(y)
    k = len(feats)
    A = [[sum(z[i] * z[j] for z in Z) + (lam if i == j else 0.0) for j in range(k)] for i in range(k)]
    b = [sum(z[i] * (yy - ym) for z, yy in zip(Z, y)) for i in range(k)]
    return {"w": _solve(A, b), "mu": mu, "sd": sd, "n": len(rows)}


def scale_of(feat, W, feats):
    s = 0.0
    for j, k in enumerate(feats):
        x = feat.get(k)
        if x is not None:
            s += W["w"][j] * (x - W["mu"][j]) / W["sd"][j]
    return 1.0 + s


class ShadowBest:
    def __init__(self, gr, scout, history=None, params=None):
        """gr: grader.Grader; scout: scout_model.ScoutGrader (its ScoutData is reused); history: settled lines_history entries."""
        self.gr, self.scout = gr, scout
        self.cfg = params if params is not None else load_params()
        self.S = scout.S
        self.Pk = scout.P("Maps 1-2", "kills")
        self._feat, self._xopp, self._fits = {}, {}, {}
        rt = [l["x"]["player_rating"] for p in gr.players for l in p.get("logs") or [] if (l.get("x") or {}).get("player_rating")]
        ka = [l["x"]["kast"] for p in gr.players for l in p.get("logs") or [] if (l.get("x") or {}).get("kast")]
        self.lg = (_mean(rt), _sd(rt) or 1.0, _mean(ka), _sd(ka) or 1.0)
        self.history = list(history or [])
        self._train = None

    # ---- features (all use only maps dated before the match day) ----
    def _conc(self, team, D):
        try:
            c = self.S.conc(tn(team), D, self.Pk)
            c = c[0] if isinstance(c, tuple) else c
            return c or None
        except Exception:
            return None

    def player_feat(self, name, team, D):
        key = (name, team or "", D)
        if key in self._feat:
            return self._feat[key]
        f = {"oppadj": None, "rating": None, "kast": None}
        p = self.gr.find(name, team)
        if p:
            logs = [l for l in p.get("logs") or [] if l["date"] < D and l.get("rd") and l.get("kills") is not None and (l.get("mid") or 0) > 0]
            logs = sorted(logs, key=lambda l: (l["date"], l.get("n") or 0))[-60:]
            if len(logs) >= 8:
                num = den = den_adj = 0.0
                for i, l in enumerate(reversed(logs)):
                    w = 0.5 ** (i / 30.0)
                    fo = self._conc(l.get("opp"), D) or 1.0
                    num += w * l["kills"]
                    den += w * l["rd"]
                    den_adj += w * l["rd"] * fo
                if den > 0 and den_adj > 0 and num > 0:
                    f["oppadj"] = math.log((num / den_adj) / (num / den))
                xs = [(l["x"].get("player_rating"), l["x"].get("kast")) for l in logs[-30:] if l.get("x") and l["x"].get("player_rating")]
                if len(xs) >= 6:
                    lr, sr, lk, sk = self.lg
                    f["rating"] = (_mean([a for a, _ in xs]) - lr) / sr
                    ks = [b for _, b in xs if b is not None]
                    if ks:
                        f["kast"] = (_mean(ks) - lk) / sk
        self._feat[key] = f
        return f

    def features(self, e):
        D = str(e.get("start") or "")[:10] or "9999"
        team, opp = e.get("team"), e.get("opponent") or ""
        parts = [self.player_feat(n, team, D) for n in names_of(e)]
        out = {"oppadj": None, "oppgive": None, "rating": None, "kast": None, "mkt": mkt_of(e)}
        for k in ("oppadj", "rating", "kast"):
            v = [p[k] for p in parts if p.get(k) is not None]
            out[k] = _mean(v)
        oc = self._conc(opp, D)
        if oc and oc > 0 and self.S.league_dpr:
            out["oppgive"] = math.log(oc / self.S.league_dpr)
        return out

    def soft_opp_x(self, e, ev):
        """Same measure as the soft-opponent rule (PR 75 / 77): log(opponent gives up / mean of the opponents he faced)."""
        names = names_of(e)
        if len(names) != 1 or not e.get("opponent"):
            return None
        D = str(e.get("start") or "9999")[:10] or "9999"
        key = (names[0], e.get("team") or "", tn(e["opponent"]), D, ev)
        if key in self._xopp:
            return self._xopp[key]
        x = None
        try:
            import scout_model as SM
            p, o = self.gr.find(names[0], e.get("team")), tn(e["opponent"])
            pr = [r for r in self.S.prior(p, D) if r["rd"] and r["k"] is not None] if p else []
            if pr and o:
                lan_on = ev == "lan" and bool(SM.DEF.get("lan_data", 1))
                prl = [r for r in pr if r["ev"] == "lan"] if lan_on else []
                KL = float(SM.DEF.get("lan_k_rd", 150.0))
                cfun = (lambda t: self.S.conc_ev(t, D, SM.DEF, "lan", KL)) if lan_on else (lambda t: self.S.conc(t, D, SM.DEF))
                c_o = cfun(o)
                if c_o:
                    cs = [c for c in (cfun(r["opp"]) for r in (prl if lan_on and prl else pr)[-60:]) if c]
                    if cs:
                        x = math.log(c_o / (sum(cs) / len(cs)))
        except Exception:
            x = None
        self._xopp[key] = x
        return x

    # ---- training rows from settled history ----
    def row_of(self, e):
        lk, ss, r0 = e.get("lock") or {}, e.get("shadow_s") or {}, e.get("result") or {}
        st = stat_of(e)
        if not st or not names_of(e) or lk.get("proj") is None or lk.get("pick") not in ("OVER", "UNDER"):
            return None
        if ss.get("skipped") or ss.get("proj") is None or r0.get("act") is None or r0.get("outcome") == "void":
            return None
        try:
            base, line, act = float(ss["proj"]), float(lk.get("line", e.get("line"))), float(r0["act"])
        except Exception:
            return None
        if base <= 0 or line <= 0:
            return None
        sx = e.get("shadow_x") or {}
        feat = sx.get("feat") if isinstance(sx.get("feat"), dict) else self.features(e)
        return {"day": ct_day(e["start"]), "st": st, "period": period_of(e), "base": base, "line": line, "act": act, "feat": feat}

    def train_rows(self):
        if self._train is None:
            since = self.cfg.get("train_since") or ""
            rows = []
            for e in self.history:
                try:
                    if not e.get("start") or ct_day(e["start"]) < since:
                        continue
                    r = self.row_of(e)
                except Exception:
                    r = None
                if r:
                    rows.append(r)
            self._train = rows
        return self._train

    def fit_for(self, day):
        """Weights per stat and the 5-day bias, from settled rows on CT days before `day` only."""
        if day in self._fits:
            return self._fits[day]
        c = self.cfg
        prior = [r for r in self.train_rows() if r["day"] < day]
        W = {}
        for st in ("kills", "hs"):
            t = [r for r in prior if r["st"] == st]
            W[st] = ridge_fit(t, c["feats"], float(c["ridge_lambda"]), c["target_clip"]) if len(t) >= int(c["min_rows_per_stat"]) else None
        if any(v is None for v in W.values()):
            W = None   # same as the backtest: no factor scaling until both stats have enough rows
        pdays = sorted(set(r["day"] for r in prior))[-int(c["bias_days"]):]
        shift = {}
        for r in prior:
            if r["day"] in pdays:
                shift.setdefault((r["st"], r["period"]), []).append((r["act"] - r["base"]) / r["line"])
        bias = {k: (sum(v) / len(v) if len(v) >= int(c["bias_min_rows"]) else 0.0) for k, v in shift.items()}
        self._fits[day] = (W, bias, len(prior))
        return self._fits[day]

    # ---- grade one entry at lock ----
    def grade_entry(self, e):
        lk, ss = e.get("lock") or {}, e.get("shadow_s") or {}
        st = stat_of(e)
        if not st:
            return {"skipped": "stat not graded"}
        if not lk or lk.get("proj") is None:
            return {"skipped": "no live lock"}
        if ss.get("skipped") or ss.get("proj") is None:
            return {"skipped": "no scout projection"}
        c = self.cfg
        line = float(lk.get("line", e["line"]))
        base = float(ss["proj"])
        per = period_of(e)
        n = len(names_of(e))
        day = ct_day(e["start"])
        W, bias, n_train = self.fit_for(day)
        feat = self.features(e)
        proj, steps = base, [["scout projection", round(base, 2)]]
        if W is not None:
            proj = base * scale_of(feat, W[st], c["feats"])
            steps.append(["C factors", round(proj, 2)])
        b = bias.get((st, per), 0.0)
        if b:
            proj = proj + b * line
            steps.append(["5-day bias %+.1f%%" % (100 * b), round(proj, 2)])
        po, p_push, pu = residual_probs(round(proj, 1), line, st, per, n)
        pick = ("OVER" if round(proj, 1) >= line else "UNDER") if abs(po - pu) < 1e-6 else ("OVER" if po > pu else "UNDER")
        ev = ss.get("ev") or lk.get("ev")
        x = self.soft_opp_x(e, ev) if n == 1 else None
        soft_ev = c.get("soft_opp_ev", "online")
        soft = bool(pick == "UNDER" and x is not None and x >= float(c["soft_opp_x_min"])
                    and (not soft_ev or ev == soft_ev))
        if soft:
            pick = "OVER"
        # Raw Overs (not soft-flips): keep only when P(over) clears over_p_min and, if required, a pre-start market price exists.
        if pick == "OVER" and not soft:
            if po < float(c.get("over_p_min", 0.53)) or (c.get("over_require_mkt") and feat.get("mkt") is None):
                pick = "UNDER"
        p_pick = round(po if pick == "OVER" else pu, 4)
        be = break_even(e.get("book"), lk.get("odds", e.get("odds")))
        grade = letter_from_p(p_pick, pick, c.get("grade_scale_over"), c.get("grade_scale_under"))
        if soft:
            grade = c.get("soft_opp_letter") or SOFT_OPP_LETTER
        tier = "EDGE" if p_pick >= float(c["edge_p_min"]) else "NO EDGE"
        out = {"model": MODEL, "line": line, "proj": round(proj, 1), "pick": pick, "p_over": round(po, 4), "p_pick": round(p_pick, 4),
               "be": round(be, 4), "grade": grade, "tier": tier, "period": per,
               "base": "scout", "base_proj": round(base, 1), "steps": steps, "soft_opp": soft,
               "x_opp": None if x is None else round(x, 4), "bias": round(b, 4), "train_rows": n_train,
               "fit": None if W is None else {s: {"w": [round(v, 5) for v in W[s]["w"]], "n": W[s]["n"]} for s in W},
               "feat": {k: (None if v is None else round(v, 5)) for k, v in feat.items()}}
        if n > 1:
            out["combo"] = True
        return out


# ---- walk-forward record (python shadow_best.py) ----
def backtest(gr, scout, entries, params=None):
    """Each CT day graded with weights / bias fit on earlier CT days only, using the stored scout projection and lock."""
    sb = ShadowBest(gr, scout, history=entries, params=params)
    out = []
    for e in entries:
        r = None
        try:
            r = sb.row_of(e)
        except Exception:
            pass
        if not r or r["day"] < (sb.cfg.get("train_since") or ""):
            continue
        g = sb.grade_entry(dict(e, shadow_x=None))
        if g.get("skipped"):
            continue
        res = e.get("result") or {}
        act = float(res["act"])
        if act == g["line"] or res.get("outcome") == "push":
            continue
        out.append({"day": r["day"], "book": e.get("book"), "pick": g["pick"], "grade": g["grade"], "tier": g["tier"],
                    "hit": (act > g["line"]) == (g["pick"] == "OVER"),
                    "live_hit": (act > g["line"]) == ((e.get("lock") or {}).get("pick") == "OVER"),
                    "scout_hit": (act > g["line"]) == ((e.get("shadow_s") or {}).get("pick") == "OVER")})
    return out


if __name__ == "__main__":
    from grader import Grader, load_players, merge_cito, load_strength
    import scout_model
    d = load_players("players.json")
    pl, _ = merge_cito(d.get("players", []))
    gr = Grader(pl, d.get("ranks") or {}, strength=load_strength())
    E = json.load(open("lines_history.json", encoding="utf-8"))["entries"]
    rs = backtest(gr, scout_model.ScoutGrader(gr), E)

    def rec(v):
        return "%d-%d %.1f%%" % (sum(v), len(v) - sum(v), 100 * sum(v) / len(v)) if v else "-"
    for d in sorted(set(r["day"] for r in rs)) + ["ALL"]:
        s = [r for r in rs if d == "ALL" or r["day"] == d]
        print(d, "best", rec([r["hit"] for r in s]), "| scout", rec([r["scout_hit"] for r in s]), "| live", rec([r["live_hit"] for r in s]),
              "| EDGE", rec([r["hit"] for r in s if r["tier"] == "EDGE"]), "| NO EDGE", rec([r["hit"] for r in s if r["tier"] != "EDGE"]))
        if d == "ALL":
            for g in ("A", "B", "C", "D", "F"):
                print(" ", g, rec([r["hit"] for r in s if r["grade"] == g]))
