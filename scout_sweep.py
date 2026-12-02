"""Walk-forward Bo3 sweep predictor for Shadow S.

Fits two ridge logistics on completed best-of-3 series dated strictly before the
match day: P(the series is 2-0) and P(the player's team is the sweeper | 2-0).
P(team is swept) = P(2-0) * (1 - P(team sweeps | 2-0)).

Every input (Elo, recent form, historical sweep rates, likely-map win rates,
LAN/online, head-to-head) is taken from maps and series before that day.
Coefficients are refit from those earlier series only and cached by day.
Pure Python (no numpy) so fetch_lines / GitHub Actions can run it.
"""
import bisect, collections, math
from grader import tn, winp

# Shrink priors: league 2-0 rate (~58% of Bo3s through mid-November) and
# per-side sweep rate (~ half of that). Fixed, not fit, so walk-forward features
# do not leak the test window's 2-0 rate.
DEF = {
    "p_swept_min": 0.30,
    "rule": "skip",
    "min_train": 200,
    "min_sweep_train": 40,
    "l2": 1.0,
    "p20_prior": 0.585,
    "sweep_prior": 0.29,
    "hist_n": 30,
    "hist_k": 10.0,
    "h2h_k": 3.0,
    "map_k": 10.0,
}


def sweep_cfg(cfg=None):
    extra = (cfg or {}).get("sweep") if isinstance(cfg, dict) else None
    return dict(DEF, **(extra or {}))


def is_sweep_skip(p_swept, cfg=None):
    """True when an Over should be a no-pick: P(team is swept) is at or above the cutoff."""
    cfg = cfg or DEF
    try:
        return p_swept is not None and float(p_swept) >= float(cfg.get("p_swept_min", DEF["p_swept_min"]))
    except (TypeError, ValueError):
        return False


def _sig(x):
    if x > 30:
        return 1.0
    if x < -30:
        return 0.0
    return 1.0 / (1.0 + math.exp(-x))


def _dot(a, b):
    return sum(x * y for x, y in zip(a, b))


def _solve(A, b):
    """Gaussian elimination with partial pivoting. A is p x p, b length p."""
    n = len(b)
    M = [A[i][:] + [b[i]] for i in range(n)]
    for i in range(n):
        piv = max(range(i, n), key=lambda r: abs(M[r][i]))
        M[i], M[piv] = M[piv], M[i]
        d = M[i][i]
        if abs(d) < 1e-12:
            d = 1e-12
            M[i][i] = d
        inv = 1.0 / d
        for j in range(i, n + 1):
            M[i][j] *= inv
        for r in range(n):
            if r == i:
                continue
            f = M[r][i]
            if f == 0:
                continue
            for j in range(i, n + 1):
                M[r][j] -= f * M[i][j]
    return [M[i][n] for i in range(n)]


def fit_logit(X, y, l2=1.0):
    """Ridge logistic; intercept (column 0) is unpenalized. X is a list of feature rows."""
    if not X:
        raise ValueError("empty design")
    n, p = len(X), len(X[0])
    b = [0.0] * p
    for _ in range(60):
        H = [[0.0] * p for _ in range(p)]
        g = [0.0] * p
        for i in range(n):
            xi = X[i]
            pi = _sig(_dot(xi, b))
            w = pi * (1.0 - pi)
            r = pi - y[i]
            for a in range(p):
                g[a] += xi[a] * r
                wxa = w * xi[a]
                Ha = H[a]
                for c in range(p):
                    Ha[c] += wxa * xi[c]
        for a in range(1, p):
            H[a][a] += l2
            g[a] += l2 * b[a]
        try:
            step = _solve(H, g)
        except Exception:
            break
        b = [b[j] - step[j] for j in range(p)]
        if max(abs(s) for s in step) < 1e-9:
            break
    return b


def _shrink(val, n, prior, k):
    if val is None:
        return prior
    return (val * n + k * prior) / (n + k)


def build_series(S, players):
    """Completed Bo3 series from player map logs. One row per mid."""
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
            T[t][mid].setdefault(r["n"], dict(date=r["date"], map=r["map"], rd=r["rd"],
                                              rw=r["rw"], opp=r["opp"], ev=r["ev"]))
    series = {}
    for t, mids in T.items():
        for mid, maps in mids.items():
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
            rec = series.setdefault(mid, dict(mid=mid, date=maps[1]["date"], ev=maps[1]["ev"],
                                              maps=[maps[n]["map"] for n in ns], side={}))
            rec["side"][t] = dict(w=w, l=l, opp=o)
    rows = []
    for mid, s in series.items():
        sides = s["side"]
        a = sorted(sides)[0]
        b = sides[a]["opp"]
        w, l = sides[a]["w"], sides[a]["l"]
        outcome = "a20" if (w, l) == (2, 0) else "b20" if (w, l) == (0, 2) else "21"
        rows.append(dict(mid=mid, date=s["date"], ev=s["ev"], a=a, b=b, outcome=outcome,
                         a_won=w > l, maps=s["maps"]))
    rows.sort(key=lambda r: (r["date"], r["mid"] if r["mid"] is not None else 0))
    return rows


class SweepPredictor:
    """Fit-on-past, predict P(team is swept 0-2) for a Bo3 on day D."""

    def __init__(self, S, gr, cfg=None, veto_top=None, hyper=None):
        self.S = S
        self.gr = gr
        self.cfg = sweep_cfg(cfg)
        self.veto_top = veto_top
        self.hyper = hyper or {}
        self.series = build_series(S, getattr(gr, "players", None))
        self._hist = collections.defaultdict(list)  # team -> (date, won, swept_for, swept_against, opp, is_20)
        for r in self.series:
            for t, o, won in ((r["a"], r["b"], r["a_won"]), (r["b"], r["a"], not r["a_won"])):
                swept_for = (r["outcome"] == "a20" and t == r["a"]) or (r["outcome"] == "b20" and t == r["b"])
                swept_ag = (r["outcome"] == "b20" and t == r["a"]) or (r["outcome"] == "a20" and t == r["b"])
                self._hist[t].append((r["date"], won, swept_for, swept_ag, o, r["outcome"] != "21"))
        self._hd = {t: [x[0] for x in v] for t, v in self._hist.items()}
        self._feat = [self._row_features(r) for r in self.series]
        self._y2 = [0.0 if r["outcome"] == "21" else 1.0 for r in self.series]
        self._ys = [1.0 if r["outcome"] == "a20" else 0.0 for r in self.series]
        self._coef = {}  # day -> (b2, bs) or None

    def _prior(self, t, D, k=None):
        if t not in self._hist:
            return []
        k = k if k is not None else int(self.cfg["hist_n"])
        return self._hist[t][:bisect.bisect_left(self._hd[t], D)][-k:]

    def _rates(self, ps):
        n = len(ps)
        if not n:
            return (None, None, None, None, 0)
        return (sum(x[1] for x in ps) / n, sum(x[2] for x in ps) / n,
                sum(x[3] for x in ps) / n, sum(x[5] for x in ps) / n, n)

    def _map_wr(self, t, D, maps_w):
        lst = [g for g in self.S.team_prior_maps(t, D)[-150:] if isinstance(g.get("rw"), (int, float)) and g.get("rd")]
        if not lst:
            return None
        base = sum(g["rw"] > g["rd"] / 2 for g in lst) / len(lst)
        if not maps_w:
            return base
        k = self.cfg["map_k"]
        per = collections.defaultdict(lambda: [0, 0])
        for g in lst:
            per[g["map"]][0] += g["rw"] > g["rd"] / 2
            per[g["map"]][1] += 1
        return sum(w * (per[m][0] + k * base) / (per[m][1] + k) for m, w in maps_w.items())

    def _veto(self, a, b, D):
        if not self.veto_top:
            return {}
        try:
            vw = self.S.veto(a, b, D, self.hyper) or {}
            return self.veto_top(vw, 3) or {}
        except Exception:
            return {}

    def features(self, a, b, D, ev=None):
        """Feature rows (f2, fs) for team a vs opponent b, all inputs strictly before D.

        f2 is P(2-0); fs is P(a is the sweeper | 2-0).
        """
        a, b = tn(a), tn(b)
        ea, eb = self.gr.elo(a, D), self.gr.elo(b, D)
        pw = winp(ea, eb)
        pw = min(max(pw, 1e-3), 1 - 1e-3)
        pa, pb = self._prior(a, D), self._prior(b, D)
        fa, fb = self._rates(pa), self._rates(pb)
        hk = self.cfg["hist_k"]
        p20, swp = self.cfg["p20_prior"], self.cfg["sweep_prior"]
        sa = _shrink(fa[3], fa[4], p20, hk)
        sb = _shrink(fb[3], fb[4], p20, hk)
        wa = _shrink(fa[0], fa[4], 0.5, hk)
        wb = _shrink(fb[0], fb[4], 0.5, hk)
        swa = _shrink(fa[1], fa[4], swp, hk)
        swda = _shrink(fa[2], fa[4], swp, hk)
        swb = _shrink(fb[1], fb[4], swp, hk)
        swdb = _shrink(fb[2], fb[4], swp, hk)
        vt = self._veto(a, b, D)
        ma, mb = self._map_wr(a, D, vt), self._map_wr(b, D, vt)
        ma = 0.5 if ma is None else ma
        mb = 0.5 if mb is None else mb
        h = [x for x in self._prior(a, D, 200) if x[4] == b]
        hn = len(h)
        hs = _shrink((sum(x[5] for x in h) / hn) if h else None, hn, p20, self.cfg["h2h_k"])
        hw = _shrink((sum(x[1] for x in h) / hn) if h else None, hn, 0.5, self.cfg["h2h_k"])
        d = abs(pw - 0.5)
        lan = 1.0 if ev == "lan" else 0.0
        f2 = [1.0, d, d * d, (sa + sb) / 2 - p20, abs(ma - mb), abs(wa - wb), lan, hs - p20]
        lp = math.log(pw / (1 - pw))
        fs = [1.0, lp, (swa + swdb) - (swb + swda), ma - mb, wa - wb, hw - 0.5]
        return f2, fs, pw

    def _row_features(self, r):
        return self.features(r["a"], r["b"], r["date"], r.get("ev"))

    def _fit_before(self, D):
        if D in self._coef:
            return self._coef[D]
        i = bisect.bisect_left([r["date"] for r in self.series], D)
        min_n = int(self.cfg["min_train"])
        if i < min_n:
            self._coef[D] = None
            return None
        X2 = [self._feat[j][0] for j in range(i)]
        y2 = self._y2[:i]
        sw_i = [j for j in range(i) if self._y2[j] == 1.0]
        if len(sw_i) < int(self.cfg.get("min_sweep_train", 40)):
            self._coef[D] = None
            return None
        Xs = [self._feat[j][1] for j in sw_i]
        ys = [self._ys[j] for j in sw_i]
        l2 = float(self.cfg["l2"])
        self._coef[D] = (fit_logit(X2, y2, l2), fit_logit(Xs, ys, l2))
        return self._coef[D]

    def predict(self, team, opp, day, ev=None, bo=3):
        """P(team is swept 0-2) for a Bo3 on `day`. None when the format is not Bo3 or the fit is thin."""
        if bo is not None and bo != 3:
            return None
        team, opp, day = tn(team), tn(opp), str(day or "")[:10]
        if not team or not opp or not day:
            return None
        coef = self._fit_before(day)
        if not coef:
            return None
        b2, bs = coef
        f2, fs, pw = self.features(team, opp, day, ev)
        p20 = _sig(_dot(f2, b2))
        p_side = _sig(_dot(fs, bs))  # P(team sweeps | 2-0)
        p_sweep = p20 * p_side
        p_swept = p20 * (1.0 - p_side)
        return {"p_20": p20, "p_sweep": p_sweep, "p_swept": p_swept, "pw": pw}
