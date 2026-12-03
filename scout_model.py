"""Scout-style factor projection (candidate / shadow). Reads players.json-derived data only. No network.

Pipeline (one prop = one player, one stat, one scope: "Maps 1-2" = 2 maps, "Map 1" = 1 map):
  FORM      kills per round (KPR): recency-weighted over every logged map this season (half-life HL maps),
            blended with the raw season KPR (w_szn, always > 0: owner rule) and with head-to-head KPR vs this
            opponent shrunk toward his own KPR (used from a single prior meeting: owner rule).
  ROUNDS    expected rounds per map: both teams' recency-weighted rounds per map (shrunk to the league average),
            fitted linearly with the Elo closeness pw * (1 - pw).  projection = KPR x rounds x maps.
  LAN       his KPR in tonight's setting (LAN / online) vs his all-settings KPR, shrunk.
  OPPONENT  deaths per player-round the opponent gives up vs the average of the opponents he faced.
  MAPS      simulated veto: each map's chance of being played (both teams' recent map shares over the active pool),
            his per-map KPR vs his all-map KPR (shrunk), and per-map rounds.
  ELO       team Elo win chance (pw - 0.5).
  Each factor enters log(mean) with a coefficient fitted jointly (Poisson GLM) on a chronological train split.
  Headshots = kills projection x his shrunk headshots-per-kill.
Only data dated strictly before the match day is used.
"""
import bisect, math
from grader import tn, teq, winp, is_map1, letter_from_edge, break_even, apply_grade_cap
from scout_sweep import SweepPredictor, sweep_cfg, is_sweep_skip
from scout_close import ClosePredictor

LEAGUE_KPR = 0.68
DEF = {"lan_data": 1, "lan_k_rd": 150.0, "hl": 30.0, "m": 80.0, "w_szn": 0.2, "m_h2h": 60.0, "w_h2h": 0.15,
       "k_lan": 150.0, "k_map": 120.0, "k_opp": 200.0, "k_rd": 6.0, "hl_rd": 20.0,
       "veto_days": 180, "pool_days": 60, "k_veto": 1.5, "k_hs": 40.0, "hl_hs": 30.0,
       # rounds per map: rd = a + b * base + c * pw(1-pw); refit by scout_backtest.py
       "rd_a": 0.0, "rd_b": 1.0, "rd_c": 0.0,
       # log-mean coefficients (0 = factor off); refit by scout_backtest.py
       # blowout: a map won / lost by >= blow_thr rounds (13-5 or worse). P(blowout win / loss) per map =
       # sigmoid(c0 + c1 * d + c2 * d^2), d = Elo win chance - 0.5; L_* = league kills-per-round ratio in that state.
       "blow_thr": 8, "k_blow": 150.0, "bw_c": [-1.1, 0.0, 0.0], "bl_c": [-1.1, 0.0, 0.0],
       "L_bw": 1.0, "L_bl": 1.0, "L_cl": 1.0,
       "b0": 0.0, "b_lan": 0.0, "b_opp": 0.0, "b_maps": 0.0, "b_mapr": 0.0, "b_elo": 0.0, "b_blow": 0.0, "b_blowp": 0.0}


def _day_ord(d):
    try:
        y, m, dd = int(d[:4]), int(d[5:7]), int(d[8:10])
        import datetime
        return datetime.date(y, m, dd).toordinal()
    except Exception:
        return None


class ScoutData:
    def __init__(self, players, grader):
        self.gr = grader
        self.rows = {}        # id(p) -> list of map rows ascending
        self.dates = {}
        team_maps = {}        # team -> {(mid,n): row}
        allmaps = {}
        for p in players:
            logs = p.get("logs") or []
            pos = {(l.get("date"), l.get("n"), tn(l.get("opp"))) for l in logs if (l.get("mid") or 0) > 0}
            out = []
            for l in logs:
                mid = l.get("mid")
                if mid is None or l.get("n") is None or not l.get("date"):
                    continue
                if mid < 0 and (l.get("date"), l.get("n"), tn(l.get("opp"))) in pos:
                    continue   # Cito duplicate of a bo3.gg map
                rd = l.get("rd")
                r = {"date": l["date"], "mid": mid, "n": l["n"], "map": l.get("map"), "opp": tn(l.get("opp")),
                     "k": l.get("kills"), "hs": l.get("hs"), "d": l.get("d"),
                     "rd": float(rd) if isinstance(rd, (int, float)) and rd >= 13 else None,
                     "rw": l.get("rw"), "ev": l.get("ev")}
                out.append(r)
                t = tn(p.get("team"))
                if t and r["rd"]:
                    g = team_maps.setdefault(t, {}).setdefault((mid, r["n"]), {"date": r["date"], "map": r["map"], "rd": r["rd"],
                                                                                "opp": r["opp"], "ev": r["ev"], "dsum": 0.0, "np": 0,
                                                                                "rw": r["rw"] if isinstance(r["rw"], (int, float)) else None})
                    if r["d"] is not None:
                        g["dsum"] += float(r["d"])
                        g["np"] += 1
                    allmaps[(mid, r["n"])] = (r["date"], r["map"])
            out.sort(key=lambda r: (r["date"], r["mid"], r["n"]))
            self.rows[id(p)] = out
            self.dates[id(p)] = [r["date"] for r in out]
        self._maxn = {}
        for p in players:
            for l in p.get("logs") or []:
                if l.get("mid") is not None and isinstance(l.get("n"), int):
                    k = str(l["mid"])
                    self._maxn[k] = max(self._maxn.get(k, 0), l["n"])
        self.team = {}
        for t, d in team_maps.items():
            lst = sorted(d.values(), key=lambda g: g["date"])
            self.team[t] = (lst, [g["date"] for g in lst])
        gl = sorted(allmaps.values())
        self.gmaps = gl
        self.gdates = [x[0] for x in gl]
        self._pool, self._conc, self._trd, self._share = {}, {}, {}, {}
        # league rounds per map / deaths per player-round (whole file; only used as shrink targets)
        rds = [g["rd"] for lst, _ in self.team.values() for g in lst]
        self.league_rd = sum(rds) / len(rds) if rds else 21.0
        dd = sum(g["dsum"] for lst, _ in self.team.values() for g in lst)
        pr = sum(g["rd"] * g["np"] for lst, _ in self.team.values() for g in lst)
        self.league_dpr = dd / pr if pr else LEAGUE_KPR

    def bo_of(self, mid):
        """Format of a past match from the maps it logged: a 4th or 5th map means best-of-5, else best-of-3.
        (A Bo5 won 3-0 looks like a Bo3 here; live grades read the format from games.json.)"""
        return 5 if self._maxn.get(str(mid), 0) >= 4 else 3

    def prior(self, p, D):
        i = bisect.bisect_left(self.dates[id(p)], D)
        return self.rows[id(p)][:i]

    def ev_of(self, p, mid=None, D=None):
        for r in reversed(self.rows[id(p)]):
            if (mid is not None and str(r["mid"]) == str(mid)) or (mid is None and r["date"] == D):
                if r["ev"]:
                    return r["ev"]
        return None

    # ---- team-level pieces (all strictly before D, memoized)
    def team_prior_maps(self, t, D):
        x = self.team.get(t)
        if not x:
            return []
        return x[0][:bisect.bisect_left(x[1], D)]

    def conc_ev(self, t, D, P, ev, k):
        """conc() from the team's maps of one event type only, shrunk to its all-maps conc() by k rounds."""
        key = (t, D, ev, k)
        if key not in self._conc:
            base = self.conc(t, D, P)
            lst = [g for g in self.team_prior_maps(t, D) if g["np"] >= 3 and g.get("ev") == ev][-60:]
            dd = pr = 0.0
            for i, g in enumerate(reversed(lst)):
                w = 0.5 ** (i / 30.0)
                dd += w * g["dsum"] / g["np"]
                pr += w * g["rd"]
            self._conc[key] = (dd + k * base) / (pr + k) if base and lst else base
        return self._conc[key]

    def pool(self, D):
        if D not in self._pool:
            o = _day_ord(D)
            lo = bisect.bisect_left(self.gdates, _ord_to_iso(o - DEF["pool_days"]))
            hi = bisect.bisect_left(self.gdates, D)
            c = {}
            for _, m in self.gmaps[lo:hi]:
                if m:
                    c[m] = c.get(m, 0) + 1
            n = sum(c.values()) or 1
            self._pool[D] = sorted(m for m, v in c.items() if v / n >= 0.03)
        return self._pool[D]

    def shares(self, t, D, P):
        """Team's share of each pool map among its Maps 1-2 slots in the last veto_days (smoothed toward uniform)."""
        key = (t, D)
        if key not in self._share:
            pool = self.pool(D)
            lo = _ord_to_iso(_day_ord(D) - P["veto_days"])
            c, n = {}, 0
            for g in self.team_prior_maps(t, D):
                if g["date"] >= lo and g["map"] in pool:
                    c[g["map"]] = c.get(g["map"], 0) + 1
                    n += 1
            k = P["k_veto"]
            self._share[key] = ({m: (c.get(m, 0) + k / len(pool)) / (n + k) for m in pool} if pool else {}, n)
        return self._share[key]

    def veto(self, t, o, D, P):
        """Each pool map's chance of being one of the played maps (weights sum to 1)."""
        sa, na = self.shares(t, D, P)
        sb, nb = self.shares(o, D, P) if o else ({}, 0)
        pool = self.pool(D)
        if not pool:
            return {}
        u = 1.0 / len(pool)
        if na and nb:
            w = {m: sa.get(m, u) + sb.get(m, u) for m in pool}
        elif na or nb:
            w = dict(sa if na else sb)
        else:
            w = {m: u for m in pool}
        tw = sum(w.values()) or 1.0
        return {m: v / tw for m, v in w.items()}

    def team_rd(self, t, D, P):
        key = (t, D)
        if key not in self._trd:
            lst = self.team_prior_maps(t, D)[-80:]
            s = w_ = 0.0
            per = {}
            for i, g in enumerate(reversed(lst)):
                w = 0.5 ** (i / P["hl_rd"])
                s += w * g["rd"]
                w_ += w
                pm = per.setdefault(g["map"], [0.0, 0.0])
                pm[0] += g["rd"]
                pm[1] += 1
            base = (s + P["k_rd"] * self.league_rd) / (w_ + P["k_rd"])
            self._trd[key] = (base, {m: (v[0] + P["k_rd"] * base) / (v[1] + P["k_rd"]) for m, v in per.items()}, len(lst))
        return self._trd[key]

    def conc(self, t, D, P):
        """Deaths per player-round the team gives up (its own players' deaths), recency-weighted, shrunk to league."""
        key = (t, D)
        if key not in self._conc:
            lst = [g for g in self.team_prior_maps(t, D) if g["np"] >= 3][-60:]
            dd = pr = 0.0
            for i, g in enumerate(reversed(lst)):
                w = 0.5 ** (i / 30.0)
                dd += w * g["dsum"] / g["np"]
                pr += w * g["rd"]
            self._conc[key] = (dd + P["k_opp"] * self.league_dpr) / (pr + P["k_opp"]) if lst else None
        return self._conc[key]


def _sig(c, d):
    z = c[0] + c[1] * d + c[2] * d * d
    return 1.0 / (1.0 + math.exp(-z))


def blow_state(r, thr):
    """'bw' (his team won the map by >= thr rounds), 'bl' (lost by >= thr), 'cl' (closer), None (no round data)."""
    if not r.get("rd") or r.get("rw") is None:
        return None
    m = 2 * float(r["rw"]) - float(r["rd"])
    return "bw" if m >= thr else "bl" if m <= -thr else "cl"


def blow_probs(pw, P):
    d = pw - 0.5
    bw, bl = _sig(P["bw_c"], d), _sig(P["bl_c"], d)
    if bw + bl > 0.95:
        f = 0.95 / (bw + bl)
        bw, bl = bw * f, bl * f
    return bw, bl, 1.0 - bw - bl


def _ord_to_iso(o):
    import datetime
    return datetime.date.fromordinal(o).isoformat()


def features(S, p, team, opp, D, period=None, ev=None, P=None, bo=3):
    """Every candidate input for one player / match, strictly before day D. None if he has no usable maps."""
    P = dict(DEF, **(P or {}))
    t, o = tn(team or p.get("team")), tn(opp)
    pr = [r for r in S.prior(p, D) if r["rd"] and r["k"] is not None]
    if not pr:
        return None
    yr = D[:4]
    # FORM
    sk = sr = 0.0
    for i, r in enumerate(reversed(pr[-300:])):
        w = 0.5 ** (i / P["hl"])
        sk += w * r["k"]
        sr += w * r["rd"]
    kpr_dec = (sk + P["m"] * LEAGUE_KPR) / (sr + P["m"])
    szn = [r for r in pr if r["date"][:4] == yr] or pr
    K, R = sum(r["k"] for r in szn), sum(r["rd"] for r in szn)
    kpr_szn = K / R
    # LAN data (owner, Nov 24): a LAN match uses the player's LAN maps for form, h2h, opponent and HS inputs. Each LAN piece
    # is shrunk to the same piece from all maps by lan_k_rd rounds (150 = ~7 maps), so thin LAN samples lean on overall.
    lan_on = ev == "lan" and bool(P.get("lan_data", 1))
    KL = float(P.get("lan_k_rd", 150.0))
    prl = [r for r in pr if r["ev"] == "lan"] if lan_on else []
    if lan_on:
        sk = sr = 0.0
        for i, r in enumerate(reversed(prl[-300:])):
            w = 0.5 ** (i / P["hl"])
            sk += w * r["k"]
            sr += w * r["rd"]
        kpr_dec = (sk + KL * kpr_dec) / (sr + KL)
        szl = [r for r in prl if r["date"][:4] == yr]
        kpr_szn = (sum(r["k"] for r in szl) + KL * kpr_szn) / (sum(r["rd"] for r in szl) + KL)
    kpr = (1 - P["w_szn"]) * kpr_dec + P["w_szn"] * kpr_szn
    h = [r for r in pr if o and r["opp"] == o]
    if lan_on and [r for r in h if r["ev"] == "lan"]:
        h = [r for r in h if r["ev"] == "lan"]   # LAN meetings when there are any, else every meeting
    kpr_h2h = None
    if h:
        kh, rh = sum(r["k"] for r in h), sum(r["rd"] for r in h)
        kpr_h2h = (kh + P["m_h2h"] * kpr) / (rh + P["m_h2h"])
        kpr = (1 - P["w_h2h"]) * kpr + P["w_h2h"] * kpr_h2h
    # LAN / online
    x_lan = 0.0
    if ev in ("lan", "online"):
        se = [r for r in szn if r["ev"] == ev]
        ke, re_ = sum(r["k"] for r in se), sum(r["rd"] for r in se)
        kpr_ev = (ke + P["k_lan"] * kpr_szn) / (re_ + P["k_lan"])
        x_lan = math.log(kpr_ev / kpr_szn)
    # OPPONENT: what the opponent gives up vs the opponents he faced
    x_opp, c_o, sos = 0.0, None, None
    cfun = (lambda t: S.conc_ev(t, D, P, "lan", KL)) if lan_on else (lambda t: S.conc(t, D, P))
    c_o = cfun(o) if o else None
    if c_o:
        cs = [cfun(r["opp"]) for r in (prl if lan_on and prl else pr)[-60:]]
        cs = [c for c in cs if c]
        if cs:
            sos = sum(cs) / len(cs)
            x_opp = math.log(c_o / sos)
    # ELO
    pw = winp(S.gr.elo(t, D), S.gr.elo(o, D)) if o else 0.5
    # ROUNDS
    rt, rtm, nt = S.team_rd(t, D, P)
    ro, rom, no = S.team_rd(o, D, P) if o else (rt, rtm, 0)
    rbase = (rt + ro) / 2.0
    rd_hat = P["rd_a"] + P["rd_b"] * rbase + P["rd_c"] * pw * (1 - pw)
    # MAPS (simulated veto). Owner rule: best-of-3 -> only the 3 most likely maps (best-of-5 -> 5), renormalized.
    vw = S.veto(t, o, D, P)
    vt = veto_top(vw, bo)
    x_maps = x_mapr = x_maps_pool = x_mapr_pool = 0.0
    if vw:
        per = {}
        for r in szn:
            a = per.setdefault(r["map"], [0.0, 0.0])
            a[0] += r["k"]
            a[1] += r["rd"]
        kpm = {m: (per.get(m, [0, 0])[0] + P["k_map"] * kpr_szn) / (per.get(m, [0, 0])[1] + P["k_map"]) for m in vw}
        rdm = {m: (rtm.get(m, rt) + rom.get(m, ro)) / 2.0 for m in vw}
        x_maps_pool = math.log(sum(vw[m] * kpm[m] for m in vw) / kpr_szn)
        x_mapr_pool = math.log(sum(vw[m] * rdm[m] for m in vw) / rbase)
        x_maps = math.log(sum(vt[m] * kpm[m] for m in vt) / kpr_szn)
        x_mapr = math.log(sum(vt[m] * rdm[m] for m in vt) / rbase)
    # BLOWOUT: predicted blowout win / loss chance per map from the Elo win chance, and his own kills per round in past
    # blowout wins / blowout losses / close maps (this season, before D), each shrunk toward the league ratio for that state.
    pbw, pbl, pcl = blow_probs(pw, P)
    st_k, st_r, st_n = {"bw": 0.0, "bl": 0.0, "cl": 0.0}, {"bw": 0.0, "bl": 0.0, "cl": 0.0}, {"bw": 0, "bl": 0, "cl": 0}
    for r in szn:
        b = blow_state(r, P["blow_thr"])
        if b:
            st_k[b] += r["k"]
            st_r[b] += r["rd"]
            st_n[b] += 1
    L = {"bw": P["L_bw"], "bl": P["L_bl"], "cl": P["L_cl"]}
    kst = {b: (st_k[b] + P["k_blow"] * L[b] * kpr_szn) / (st_r[b] + P["k_blow"]) for b in L}
    mix = pbw * kst["bw"] + pbl * kst["bl"] + pcl * kst["cl"]
    lmix = pbw * L["bw"] + pbl * L["bl"] + pcl * L["cl"]
    x_blow = math.log(mix / kpr_szn)
    x_blowp = math.log(mix / (kpr_szn * lmix))
    kpm_all = sum(r["k"] for r in szn) / len(szn)
    blow = {"p_win": round(pbw, 3), "p_loss": round(pbl, 3), "n": st_n,
            "kpm": {b: (round(sum(r["k"] for r in szn if blow_state(r, P["blow_thr"]) == b) / st_n[b], 1) if st_n[b] else None) for b in L},
            "kpm_all": round(kpm_all, 1), "kpr_ratio": {b: round(kst[b] / kpr_szn, 3) for b in L}}
    # HEADSHOTS per kill
    hrows = [r for r in pr if r["hs"] is not None and r["k"]]
    hk = kk = 0.0
    for i, r in enumerate(reversed(hrows[-200:])):
        w = 0.5 ** (i / P["hl_hs"])
        hk += w * r["hs"]
        kk += w * r["k"]
    sh = [r for r in hrows if r["date"][:4] == yr] or hrows
    hs_szn = (sum(r["hs"] for r in sh) / max(1.0, sum(r["k"] for r in sh))) if sh else 0.5
    hspk = (hk + P["k_hs"] * hs_szn) / (kk + P["k_hs"])
    if lan_on:
        hk = kk = 0.0
        for i, r in enumerate(reversed([r for r in hrows if r["ev"] == "lan"][-200:])):
            w = 0.5 ** (i / P["hl_hs"])
            hk += w * r["hs"]
            kk += w * r["k"]
        hspk = (hk + P["k_hs"] * hspk) / (kk + P["k_hs"])
    nmaps = 1 if is_map1(period) else 2
    return {"kpr": kpr, "kpr_dec": kpr_dec, "kpr_szn": kpr_szn, "kpr_h2h": kpr_h2h, "n_h2h_maps": len(h),
            "rd_hat": rd_hat, "rbase": rbase, "pw": pw, "nmaps": nmaps, "hspk": hspk,
            "x_lan": x_lan, "x_opp": x_opp, "x_maps": x_maps, "x_mapr": x_mapr, "x_elo": pw - 0.5, "x_blow": x_blow, "x_blowp": x_blowp, "blow": blow,
            "veto": vw, "veto_top": vt, "bo": bo, "x_maps_pool": x_maps_pool, "x_mapr_pool": x_mapr_pool, "ev": ev, "lan_data": lan_on, "n_lan_maps": len(prl), "n_maps_sample": len(szn), "conc_opp": c_o, "sos": sos}


FACTORS = ("lan", "opp", "maps", "mapr", "elo", "maps_pool", "mapr_pool", "blow", "blowp")
MODEL = "shadow-scout-v3-close"
PARAMS_FILE = "scout_params.json"


def load_params(path=PARAMS_FILE):
    import json
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return None


def infer_ev(S, team, opp, start_day, days=3):
    """Tonight's setting (lan / online) for an upcoming match: the newest logged map of either team within `days` before
    the match day, if it says lan or online (teams usually play several days of the same event). None if unknown."""
    import datetime
    lo = _ord_to_iso(_day_ord(start_day) - days)
    best = None
    for t in (tn(team), tn(opp)):
        for g in reversed(S.team_prior_maps(t, start_day)):
            if g["date"] < lo:
                break
            if g.get("ev") in ("lan", "online"):
                if best is None or g["date"] > best[0]:
                    best = (g["date"], g["ev"])
                break
    return best[1] if best else None


def veto_top(vw, bo=3):
    """Owner rule (Nov 24): best-of-3 (and Bo1) -> keep the 3 most likely maps from the veto estimate; best-of-5 -> 5.
    Their weights are renormalized to sum to 1."""
    k = 5 if (bo or 3) >= 5 else 3
    top = sorted(vw.items(), key=lambda x: (-x[1], x[0]))[:k]
    tw = sum(w for _, w in top) or 1.0
    return {m: w / tw for m, w in top}


def likely_maps(f):
    """[map, share %] of the top-3 (Bo5: top-5) veto maps; the shares sum to 100."""
    vt = f.get("veto_top") or {}
    rows = sorted(vt.items(), key=lambda x: -x[1])
    return [[m, round(100 * w)] for m, w in rows]




# Default Scout letter calibration (overridden by scout_params.json letter_calib).
# P(over) = sigmoid(a + b * (mu-line)/sd). Fit: reconstructed Shadow S on settled
# singles 2026-11-13 ≤ start < 2026-11-24. Map 1 sd from pre-test first-map residuals.
LETTER_CALIB_DEF = {
    "method": "logistic_z",
    "sd": {"kills|Maps 1-2": 8.1338, "kills|Map 1": 5.4810,
           "hs|Maps 1-2": 5.1062, "hs|Map 1": 3.4573},
    "logistic": {"a": 0.04026, "b": 0.186556},
}


def letter_calib(cfg=None):
    """Scout letter calibration from scout_params.json, else LETTER_CALIB_DEF."""
    if cfg is None:
        cfg = load_params() or {}
    out = dict(LETTER_CALIB_DEF)
    saved = (cfg or {}).get("letter_calib") or {}
    if saved:
        out = dict(out)
        out.update(saved)
        if saved.get("sd"):
            out["sd"] = dict(LETTER_CALIB_DEF["sd"], **saved["sd"])
        if saved.get("logistic"):
            out["logistic"] = dict(LETTER_CALIB_DEF["logistic"], **saved["logistic"])
    return out


def _scout_sd(st, period, calib=None):
    calib = calib or LETTER_CALIB_DEF
    per = "Map 1" if is_map1(period) else "Maps 1-2"
    sdmap = calib.get("sd") or {}
    v = sdmap.get("%s|%s" % (st, per)) or sdmap.get("%s|Maps 1-2" % st)
    try:
        v = float(v)
    except (TypeError, ValueError):
        v = 8.1338 if st == "kills" else 5.1062
    return v if v > 1e-6 else 1.0


def scout_p_over(mu, line, st="kills", period=None, calib=None):
    """Calibrated P(actual > line) for Shadow S: sigmoid(a + b * (mu-line)/sd)."""
    calib = calib or LETTER_CALIB_DEF
    lg = calib.get("logistic") or LETTER_CALIB_DEF["logistic"]
    a, b = float(lg.get("a") or 0.0), float(lg.get("b") or 0.0)
    z = (float(mu) - float(line)) / _scout_sd(st, period, calib)
    x = a + b * z
    x = 30.0 if x > 30 else -30.0 if x < -30 else x
    return 1.0 / (1.0 + math.exp(-x))


# Soft-opponent rule (owner, Dec 1): when the opponent gives up a lot of kills the Scout never picks Under, it picks Over.
# "Gives up a lot" = x_opp = log(opponent's deaths per player-round / the average of the teams he faced) at or above
# SOFT_OPP_DEF["x_opp_min"], the 80th percentile of x_opp over settled singles before 2026-11-24 (scout_params.json soft_opp).
SOFT_OPP_DEF = {"x_opp_min": 0.0162, "rule": "over"}


def soft_opp(cfg=None):
    """Soft-opponent settings from scout_params.json, else SOFT_OPP_DEF."""
    if cfg is None:
        cfg = load_params() or {}
    return dict(SOFT_OPP_DEF, **((cfg or {}).get("soft_opp") or {}))


def is_soft_opp(x_opp, soft=None):
    soft = soft or SOFT_OPP_DEF
    try:
        return x_opp is not None and float(x_opp) >= float(soft.get("x_opp_min", SOFT_OPP_DEF["x_opp_min"]))
    except (TypeError, ValueError):
        return False


def pick_from_proj(mu, line, x_opp=None, soft=None, p_swept=None, sweep=None, keep_over=False):
    """Simple Shadow S pick: Over when the unrounded projection is at or above the line, Under when it is below.
    A tie is Over. Against a soft opponent (is_soft_opp) it is Over. If that pick is Over and the player's team
    is likely to be swept (is_sweep_skip), flip to Under, unless keep_over (the map-and-sweep exception).
    The Under flip wins over the soft-opponent rule; the exception keeps the Over."""
    if x_opp is not None and is_soft_opp(x_opp, soft):
        pick = "OVER"
    else:
        pick = "OVER" if float(mu) >= float(line) else "UNDER"
    if pick == "OVER" and is_sweep_skip(p_swept, sweep):
        return "OVER" if keep_over else "UNDER"
    return pick


def scout_result(mu, line, st, book, odds, period=None, n_players=1, ev=None, bait=False, calib=None, x_opp=None, soft=None, p_swept=None, sweep=None, keep_over=False):
    """Shadow S letter and pick. Used only by ScoutGrader.grade_entry.

    Pick is pick_from_proj (simple mu-vs-line rule, plus soft-opponent Over and
    the likely-swept Under, with the map-and-sweep exception). P(side) is the
    Scout logistic z-score calibration (not live residual_probs). Letter and
    stake come from P(chosen side) vs the book break-even, then the existing C+
    caps (bait / LAN kills). Does not call or change Grader._v1_result.
    """
    if line is None or (isinstance(line, float) and (line != line)) or float(line) == 0:
        return None
    pick = pick_from_proj(mu, line, x_opp, soft, p_swept, sweep, keep_over)
    po = scout_p_over(mu, line, st, period, calib)
    be = break_even(book, odds)
    soft_flip = (x_opp is not None and is_soft_opp(x_opp, soft) and float(mu) < float(line))
    likely = is_sweep_skip(p_swept, sweep)
    would_over = (x_opp is not None and is_soft_opp(x_opp, soft)) or (float(mu) >= float(line))
    p_pick = po if pick == "OVER" else (1.0 - po)
    epp = (p_pick - be) * 100
    g, stake = letter_from_edge(epp)
    r = {"grade": g, "pick": pick, "stake": stake,
         "p_over": round(po, 4), "p_push": 0.0, "p_pick": round(p_pick, 4),
         "be": round(be, 4), "edge_pp": round(epp, 2)}
    if soft_flip:
        r["soft_opp"] = True   # soft-opponent would have made this Over
    if p_swept is not None:
        r["p_swept"] = round(float(p_swept), 4)
    if likely and would_over:
        r["raw_pick"] = "OVER"
        if keep_over and pick == "OVER":
            r["sweep_ex"] = True
        elif pick == "UNDER":
            r["sweep_under"] = True
    apply_grade_cap(r, st, ev=ev, bait=bool(bait), det=None)
    return r



class ScoutGrader:
    """Shadow S: the Scout-style factor projection with the coefficients saved in scout_params.json."""
    def __init__(self, gr, players=None, params=None):
        self.gr = gr
        self.cfg = params if params is not None else load_params()
        self.S = ScoutData(players if players is not None else gr.players, gr) if self.cfg else None
        self.sweep = None
        if self.S is not None:
            P = dict(DEF, **((self.cfg or {}).get("hyper") or {}))
            self.sweep = SweepPredictor(self.S, gr, self.cfg, veto_top=veto_top, hyper=P)
        self.close = None
        if self.S is not None and self.sweep is not None and (self.cfg or {}).get("close", {}).get("on"):
            self.close = ClosePredictor(self.S, gr, None, self.sweep)

    def P(self, per, st):
        c = self.cfg or {}
        P = dict(DEF, **(c.get("hyper") or {}), **(c.get("rounds") or {}))
        P.update((c.get("coefs") or {}).get("%s|%s" % (per, st)) or {})
        return P

    def best_of(self, team, opp):
        """Match format from games.json (bo field) for this pair; 3 when unknown."""
        if not hasattr(self, "_games"):
            import json
            try:
                self._games = json.load(open("games.json", encoding="utf-8")).get("games") or []
            except Exception:
                self._games = []
        for g in self._games:
            if (teq(g.get("team1"), team) and teq(g.get("team2"), opp)) or (teq(g.get("team2"), team) and teq(g.get("team1"), opp)):
                if isinstance(g.get("bo"), int):
                    return g["bo"]
        return 3

    def project(self, p, st, team, opp, day, period=None, ev=None, bo=3):
        per = "Map 1" if is_map1(period) else "Maps 1-2"
        P = self.P(per, st)
        f = features(self.S, p, team, opp, day, per, ev, P, bo)
        if not f:
            return None, None, None
        mu, steps = project(f, st, P)
        return mu, f, steps

    def grade_entry(self, e, day=None):
        """Shadow grade for one lines_history entry (single player or combo). Returns a dict, or {"skipped": reason}.
        Pick uses pick_from_proj (Over when unrounded mu >= line, soft-opponent Over, likely-swept Under with a map-and-sweep exception);
        letters use scout_result, not _v1_result. {"skipped": ...} is only for ungradeable props."""
        if not self.cfg or self.S is None:
            return {"skipped": "scout_params.json missing"}
        stl = str(e.get("stat", "")).lower()
        st = "hs" if "head" in stl else "kills" if "kill" in stl else None
        if not st:
            return {"skipped": "stat not graded"}
        line = float((e.get("lock") or {}).get("line", e["line"]))
        day = day or str(e.get("start", ""))[:10]
        team, opp = e.get("team"), e.get("opponent") or ""
        ev = infer_ev(self.S, team, opp, day)
        bo = self.best_of(team, opp)
        names = [x.strip() for x in str(e["player"]).split("+") if x.strip()]
        mu, f0, steps0 = 0.0, None, None
        for n in names:
            p = self.gr.find(n, team)
            if not p:
                return {"skipped": "player not in data: " + n}
            cs = [c for c in self.gr.series(p, e.get("period")) if c["date"] < day]
            if len(cs) < 5:
                return {"skipped": "%s: only %d earlier %s (need 5)" % (n, len(cs), "Map 1 maps" if is_map1(e) else "series")}
            m, f, steps = self.project(p, st, team, opp, day, e.get("period"), ev, bo)
            if m is None:
                return {"skipped": "no usable maps for " + n}
            mu += m
            if f0 is None:
                f0, steps0 = f, steps
        bait = False
        if len(names) == 1 and f0 is not None:
            p0 = self.gr.find(names[0], team)
            if p0:
                bait = self.gr.bait(p0, st, line, day, period=e.get("period"))
        xo = f0.get("x_opp") if (len(names) == 1 and f0 is not None) else None
        swp, p_swept = sweep_cfg(self.cfg), None
        pred, ex, keep_over = None, None, False
        if self.sweep is not None and bo == 3 and team and opp:
            pred = self.sweep.predict(team, opp, day, ev, bo)
            if pred:
                p_swept = pred["p_swept"]
            # Exception is singles only: the line is one player's stat vs past series/maps.
            if pred and is_sweep_skip(p_swept, swp) and len(names) == 1 and f0 is not None:
                p0 = self.gr.find(names[0], team)
                nmaps = 1 if is_map1(e) else 2
                ex = self.sweep.exception(p0, team, day, f0.get("veto_top") or {}, st, nmaps, line, swp)
                keep_over = bool(ex and ex.get("keep"))
        # Close-fight rounds bump (singles, Maps 1-2, Bo3, would-be Under, team not likely swept): see scout_params.json "close".
        # The sweep rule owns likely-swept sides, so this never fires there. Soft-opponent Overs need no bump.
        ccfg = (self.cfg or {}).get("close") or {}
        pc, close_bump, mu_raw = None, False, mu
        if (self.close is not None and ccfg.get("on") and bo == 3 and team and opp and len(names) == 1 and not is_map1(e)):
            pc = self.close.predict(team, opp, day, ev, bo)
            if (pc and p_swept is not None and not is_sweep_skip(p_swept, swp) and mu < line
                    and not (xo is not None and is_soft_opp(xo, soft_opp(self.cfg)))):
                xb = float(ccfg.get("g", 1.0)) * (pc["p_close12"] - float(ccfg.get("c0", 0.56)))
                if xb > 0 and mu * (1.0 + xb) >= line:
                    mu, close_bump = mu * (1.0 + xb), True
        r = scout_result(mu, line, st, e.get("book"), e.get("odds"),
                         period=e.get("period"), n_players=len(names), ev=ev, bait=bait,
                         calib=letter_calib(self.cfg), x_opp=xo, soft=soft_opp(self.cfg),
                         p_swept=p_swept, sweep=swp, keep_over=keep_over)
        if not r:
            return {"skipped": "no grade for line"}
        out = {"model": MODEL, "line": line, "proj": round(mu, 1), "edge": round(mu - line, 1),
               "edge_pct": round((mu - line) / line, 4) if line else None, "grade": r["grade"], "pick": r["pick"],
               "p_pick": r.get("p_pick"), "edge_pp": r.get("edge_pp"), "soft_opp": bool(r.get("soft_opp")),
               "sweep_under": bool(r.get("sweep_under")), "sweep_ex": bool(r.get("sweep_ex")),
               "close_bump": close_bump,
               "period": "Map 1" if is_map1(e) else "Maps 1-2", "ev": ev}
        if pred:
            out["p_swept"] = round(pred["p_swept"], 4)
            out["p_sweep"] = round(pred["p_sweep"], 4)
            out["p_20"] = round(pred["p_20"], 4)
        if pc:
            out["p_close"] = round(pc["p_close12"], 4)
            out["p_close1"] = round(pc["p_close1"], 4)
            out["p_21"] = round(pc["p_21"], 4)
        if close_bump:
            out["proj_raw"] = round(mu_raw, 1)
        if r.get("raw_pick"):
            out["raw_pick"] = r["raw_pick"]
        if ex:
            out["sweep_ex_inputs"] = {k: (round(ex[k], 3) if isinstance(ex[k], float) else ex[k])
                                      for k in ("keep", "map_rel", "map_n", "map_ok", "sweep_hit", "sweep_n", "sweep_mean")}
        if len(names) == 1:
            f = f0
            out["steps"] = [[lbl, round(v, 2)] for lbl, v in steps0]
            out["inputs"] = {"kpr": round(f["kpr"], 3), "kpr_szn": round(f["kpr_szn"], 3), "kpr_recent": round(f["kpr_dec"], 3),
                             "kpr_h2h": None if f["kpr_h2h"] is None else round(f["kpr_h2h"], 3), "h2h_maps": f["n_h2h_maps"],
                             "rounds_per_map": round(f["rd_hat"], 1), "maps": f["nmaps"],
                             "hs_per_kill": round(f["hspk"], 3) if st == "hs" else None,
                             "opp_gives_up": None if f["conc_opp"] is None else round(f["conc_opp"], 3),
                             "opps_faced": None if f["sos"] is None else round(f["sos"], 3),
                             "maps_in_sample": f["n_maps_sample"], "team_win_elo": round(f["pw"], 3),
                             "lan_data": f["lan_data"], "lan_maps": f["n_lan_maps"]}
            out["likely_maps"] = likely_maps(f)
            out["blowout"] = f["blow"]   # p_win / p_loss context; b_blowp (player-specific) is in the projection, b_blow / b_elo stay off
            out["bo"] = bo
        else:
            out["combo"] = True
        return out



def project(f, st, P=None):
    """Candidate projection from features() and coefficients; returns (mu, breakdown)."""
    P = dict(DEF, **(P or {}))
    base = f["kpr"] * f["rd_hat"] * f["nmaps"]
    if st == "hs":
        base *= f["hspk"]
    steps = [("Form: kills per round x expected rounds x maps" + (" x headshots per kill" if st == "hs" else ""), base)]
    lm = math.log(base) + P["b0"]
    mu = math.exp(lm)
    if P["b0"]:
        steps.append(("Calibration", mu - base))
    for k, label in (("lan", "LAN / online"), ("opp", "Opponent"), ("maps", "Likely maps"), ("mapr", "Map rounds"), ("elo", "Elo"), ("blow", "Blowout"), ("blowp", "Blowout (player)")):
        b = P["b_" + k]
        if b:
            lm += b * f["x_" + k]
            new = math.exp(lm)
            steps.append((label, new - mu))
            mu = new
    return mu, steps
