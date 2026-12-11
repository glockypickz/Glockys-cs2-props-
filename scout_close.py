"""Walk-forward Bo3 close-fight predictor for Shadow S.

For a Bo3 on match day D, fits (on completed Bo3 series dated strictly before D) ridge logistics for
  P(any of maps 1-2 is decided by <= 3 rounds or goes to overtime), P(map 1 is), P(the series goes 3 maps = 2-1),
and a ridge linear model for the mean rounds per map over maps 1-2.
Features (all from maps / series before D): Elo closeness, both teams' shrunk close-map and OT rates (last 60 maps),
average rounds per map, both teams' win rates on the likely veto maps (closeness), head-to-head close rate, historical
2-0 rates of both teams (the sweep model's own inputs: low for both sides), LAN/online.
CT/T side balance is not in the data files, so it is not used. Pure Python (no numpy).
"""
import bisect, collections, math
from grader import tn, winp
from scout_sweep import fit_logit, _sig, _dot, _solve, _shrink

# League priors, measured once on maps dated before 2026-11-13 (fixed, so walk-forward features never see the test window).
DEF = {
    "min_train": 300,
    "l2": 1.0,
    "n_maps": 60,
    "k_close": 12.0,
    "k_ot": 25.0,
    "k_rd": 12.0,
    "h2h_k": 3.0,
    "map_k": 10.0,
    "hist_n": 30,
    "hist_k": 10.0,
    "p_close_map": 0.345,
    "p_ot_map": 0.117,
    "rd_prior": 21.5,
    "p20_prior": 0.585,
    "cols": [0, 1, 2, 3, 6],   # intercept, Elo closeness (d, d^2), both teams' close-map rate, |likely-map win-rate gap| (picked on Aug 1-Nov 12 walk-forward AUC)
    "close_margin": 3,
    "ot_rounds": 24,
}


def close_cfg(cfg=None):
    extra = (cfg or {}).get("close") if isinstance(cfg, dict) else None
    return dict(DEF, **(extra or {}))


def map_flags(g, cfg):
    """(close_or_ot, ot) for one map dict with rd and rw, else None."""
    rd, rw = g.get("rd"), g.get("rw")
    if not rd or not isinstance(rw, (int, float)):
        return None
    ot = rd > cfg["ot_rounds"]
    return (ot or abs(2 * rw - rd) <= cfg["close_margin"], ot)


def build_close_series(S, players, cfg):
    """Completed Bo3 series (maps 1-2 logged, decided): date, teams, ev, per-map close / rounds, 3-map flag."""
    T = collections.defaultdict(lambda: collections.defaultdict(dict))
    for p in players or []:
        t = tn(p.get("team"))
        if not t:
            continue
        for r in S.rows.get(id(p), []):
            mid = r.get("mid")
            if mid is None or not r.get("rd") or not isinstance(r.get("rw"), (int, float)):
                continue
            if S.bo_of(mid) > 3:
                continue
            T[t][mid].setdefault(r["n"], dict(date=r["date"], map=r["map"], rd=r["rd"], rw=r["rw"], opp=r["opp"], ev=r["ev"]))
    seen, rows = set(), []
    for t, mids in T.items():
        for mid, maps in mids.items():
            if mid in seen:
                continue
            ns = sorted(maps)
            if ns[:2] != [1, 2]:
                continue
            wins = [maps[n]["rw"] > maps[n]["rd"] / 2 for n in ns]
            w, l = sum(wins), len(wins) - sum(wins)
            if not ((w == 2 and l == 0) or (l == 2 and w == 0) or (len(ns) == 3 and max(w, l) == 2)):
                continue
            o = maps[1]["opp"]
            if not o:
                continue
            seen.add(mid)
            f = [map_flags(maps[n], cfg) for n in (1, 2)]
            a, b = sorted((t, o))
            rows.append(dict(mid=mid, date=maps[1]["date"], ev=maps[1]["ev"], a=a, b=b, three=len(ns) == 3,
                             close1=f[0][0], close12=f[0][0] or f[1][0],
                             rounds12=(maps[1]["rd"] + maps[2]["rd"]) / 2.0))
    rows.sort(key=lambda r: (r["date"], r["mid"] if r["mid"] is not None else 0))
    return rows


class ClosePredictor:
    def __init__(self, S, gr, cfg=None, sweep=None):
        self.S, self.gr = S, gr
        self.cfg = close_cfg(cfg)
        self.sweep = sweep          # a scout_sweep.SweepPredictor (for the veto-map win rates and 2-0 history); optional
        self.series = build_close_series(S, getattr(gr, "players", None), self.cfg)
        self._dates = [r["date"] for r in self.series]
        self._flags = {}            # team -> (dates, [(close, ot, rd, opp)])
        for t, (lst, dates) in S.team.items():
            fl = []
            for g in lst:
                f = map_flags(g, self.cfg)
                fl.append((f[0], f[1], g["rd"], g.get("opp")) if f else None)
            keep = [(d, x) for d, x in zip(dates, fl) if x]
            self._flags[t] = ([d for d, _ in keep], [x for _, x in keep])
        self._feat = [self.features(r["a"], r["b"], r["date"], r.get("ev")) for r in self.series]
        self._coef = {}

    def _prior(self, t, D):
        ds, xs = self._flags.get(t, ([], []))
        i = bisect.bisect_left(ds, D)
        return xs[max(0, i - int(self.cfg["n_maps"])):i]

    def features(self, a, b, D, ev=None):
        c = self.cfg
        a, b = tn(a), tn(b)
        pw = min(max(winp(self.gr.elo(a, D), self.gr.elo(b, D)), 1e-3), 1 - 1e-3)
        d = abs(pw - 0.5)
        pa, pb = self._prior(a, D), self._prior(b, D)

        def rates(ps):
            n = len(ps)
            cl = _shrink(sum(x[0] for x in ps) / n if n else None, n, c["p_close_map"], c["k_close"])
            ot = _shrink(sum(x[1] for x in ps) / n if n else None, n, c["p_ot_map"], c["k_ot"])
            rd = _shrink(sum(x[2] for x in ps) / n if n else None, n, c["rd_prior"], c["k_rd"])
            return cl, ot, rd
        ca, oa, ra = rates(pa)
        cb, ob, rb = rates(pb)
        h = [x for x in pa if x[3] == b]
        h2 = _shrink(sum(x[0] for x in h) / len(h) if h else None, len(h), c["p_close_map"], c["h2h_k"])
        ma = mb = 0.5
        hs = c["p20_prior"]
        if self.sweep is not None:
            vt = self.sweep._veto(a, b, D)
            ma, mb = self.sweep._map_wr(a, D, vt), self.sweep._map_wr(b, D, vt)
            ma = 0.5 if ma is None else ma
            mb = 0.5 if mb is None else mb
            fa, fb = self.sweep._rates(self.sweep._prior(a, D)), self.sweep._rates(self.sweep._prior(b, D))
            hk = self.sweep.cfg["hist_k"]
            hs = (_shrink(fa[3], fa[4], c["p20_prior"], hk) + _shrink(fb[3], fb[4], c["p20_prior"], hk)) / 2
        lan = 1.0 if ev == "lan" else 0.0
        return [1.0, d, d * d, (ca + cb) / 2 - c["p_close_map"], (oa + ob) / 2 - c["p_ot_map"], (ra + rb) / 2 - c["rd_prior"],
                abs(ma - mb), lan, h2 - c["p_close_map"], hs - c["p20_prior"]]

    def _sel(self, f):
        cols = self.cfg.get("cols")
        return f if not cols else [f[j] for j in cols]

    def _fit_before(self, D):
        if D in self._coef:
            return self._coef[D]
        i = bisect.bisect_left(self._dates, D)
        if i < int(self.cfg["min_train"]):
            self._coef[D] = None
            return None
        X, l2 = [self._sel(f) for f in self._feat[:i]], float(self.cfg["l2"])
        S = self.series[:i]
        co = {"close12": fit_logit(X, [1.0 if r["close12"] else 0.0 for r in S], l2),
              "close1": fit_logit(X, [1.0 if r["close1"] else 0.0 for r in S], l2),
              "three": fit_logit(X, [1.0 if r["three"] else 0.0 for r in S], l2)}
        p = len(X[0])    # ridge linear: mean rounds per map (maps 1-2)
        A = [[l2 if (j == k and j > 0) else 0.0 for k in range(p)] for j in range(p)]
        bb = [0.0] * p
        for x, r in zip(X, S):
            for j in range(p):
                bb[j] += x[j] * r["rounds12"]
                for k in range(p):
                    A[j][k] += x[j] * x[k]
        co["rounds"] = _solve(A, bb)
        self._coef[D] = co
        return co

    def predict(self, team, opp, day, ev=None, bo=3):
        """None for a non-Bo3 or a thin fit; else P(close in maps 1-2), P(map 1 close), P(2-1), expected rounds per map."""
        if bo is not None and bo != 3:
            return None
        team, opp, day = tn(team), tn(opp), str(day or "")[:10]
        if not team or not opp or not day:
            return None
        co = self._fit_before(day)
        if not co:
            return None
        x = self._sel(self.features(team, opp, day, ev))
        return {"p_close12": _sig(_dot(x, co["close12"])), "p_close1": _sig(_dot(x, co["close1"])),
                "p_21": _sig(_dot(x, co["three"])), "rounds": _dot(x, co["rounds"])}
