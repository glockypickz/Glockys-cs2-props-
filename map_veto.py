"""Map veto prediction v2: which maps get played (Map 1, Map 2, decider) for an upcoming match.

Inputs (all dated strictly before the match day, no network):
  * veto_history.json: real pick / ban sequences of past matches (who banned and picked what, in order), saved by
    cito_update.py from the match replies it already downloads.
  * players.json map logs: which maps each team played in Map 1 / Map 2 / the decider (bo3.gg, longer history).
Per team and map it estimates a pick chance and a ban chance:
  pick = recency-weighted share of the team's real picks, shrunk toward its Maps 1-2 play share;
  ban  = recency-weighted share of the team's real bans, shrunk toward "maps the opponent likes and we don't".
  Permaban: a map the team banned in most of its recent vetoes keeps a high ban chance on its own.
Owner rule (Nov 24): LAN matches use LAN-only history and online matches online-only history; a side with little
history in that setting is shrunk toward all of its matches (k_ev).
Then a standard veto is simulated (Bo3: ban, ban, pick Map 1, pick Map 2, ban, ban, decider; Bo5 / Bo1 likewise)
for both coin-flip orders. The pool is the map set of the newest real veto before the match day (else the
bo3.gg pool). Confirmed maps (listed before lock) override the simulation.
"""
import json, math

# Fitted on matches Nov 8-23 (Map 1 + Maps 1-2 pair + overlap), k_ev kept low for the owner's LAN / online rule.
# first_t2: in real vetoes before Nov 24, bo3.gg's team2 banned first (and so picked Map 1) in 131 of 201 (65%).
DEFP = {"hl": 120.0, "k_pick": 6.0, "k_ban": 3.0, "k_ev": 2.0, "w3": 0.5, "veto_days": 120, "first": 0.5,
        "first_t2": 0.65, "sharp": 4.0}


def _ord(d):
    import datetime
    try:
        return datetime.date.fromisoformat(str(d)[:10]).toordinal()
    except Exception:
        return None


def _canon(name):
    s = str(name or "").strip()
    if s.lower().startswith("de_"):
        s = s[3:]
    if not s or s.lower() in ("tba", "tbd", "tbc", "unknown", "pending", "default", "?", "-"):
        return None
    return s[0].upper() + s[1:]


def veto_row(m, tn=None):
    """Compact veto row from a Cito match with a real vetoOrder (team-attributed bans / picks), else None.
    steps: [action ('ban' / 'pick' / 'left'), team key or None, map, map number or None]."""
    if tn is None:
        from grader import tn
    vo = [s for s in (m.get("vetoOrder") or []) if isinstance(s, dict)]
    if not vo or not any(s.get("teamId") for s in vo):
        return None
    ids = {m.get("team1Id"): tn(m.get("team1Name")), m.get("team2Id"): tn(m.get("team2Name"))}
    steps = []
    for s in sorted(vo, key=lambda s: s.get("order") or 0):
        a = str(s.get("action") or "").lower()
        a = "left" if a in ("decider", "leftover", "remain") else a
        mp = _canon(s.get("mapName") or s.get("map"))
        if a not in ("ban", "pick", "left") or not mp:
            continue
        tm = ids.get(s.get("teamId")) if a != "left" else None
        if a == "pick" and not tm:
            a = "left"   # the decider is listed as a pick with no team
        steps.append([a, tm, mp, s.get("mapNumber")])
    if not steps or not m.get("startsAt"):
        return None
    return {"id": m.get("id"), "date": str(m["startsAt"])[:10], "t1": tn(m.get("team1Name")), "t2": tn(m.get("team2Name")),
            "bo": m.get("bestOf"), "steps": steps}


def load_vetoes(path="veto_history.json"):
    try:
        return json.load(open(path, encoding="utf-8")).get("matches") or []
    except Exception:
        return []


def veto_steps(n, bo):
    """[('ban'|'pick', side, slot|None)] + [('left', None, slot)]; side 0 = the team that bans first."""
    bo = 5 if (bo or 3) >= 5 else (1 if bo == 1 else 3)
    if n <= 1:
        return [("left", None, 1)] if n == 1 else []
    if bo == 1:
        return [("ban", i % 2, None) for i in range(n - 1)] + [("left", None, 1)]
    picks = min(4 if bo == 5 else 2, n - 1)
    bans = n - picks - 1
    ob = min(2, bans)
    st = [("ban", i % 2, None) for i in range(ob)]
    st += [("pick", (ob + s) % 2, s + 1) for s in range(picks)]
    st += [("ban", (ob + picks + i) % 2, None) for i in range(bans - ob)]
    return st + [("left", None, picks + 1)]


class VetoModel:
    def __init__(self, scout_data, vetoes=None, P=None, tn=None):
        from grader import tn as _tn
        self.S = scout_data
        self.tn = tn or _tn
        self.P = dict(DEFP, **(P or {}))
        self.V = []   # (date, ev, t1, t2, steps[(action, team|None, map, slot)], pool)
        for m in vetoes if vetoes is not None else load_vetoes():
            st = m.get("steps") or []
            if not st or not m.get("date"):
                continue
            self.V.append({"date": m["date"][:10], "ev": m.get("ev"), "t1": self.tn(m.get("t1")), "t2": self.tn(m.get("t2")),
                           "steps": st, "pool": sorted({s[2] for s in st if s[2]})})
        self.V.sort(key=lambda r: r["date"])
        for v in self.V:   # LAN / online from the teams' bo3.gg map logs of that match (same day +-1, same opponent)
            if v.get("ev") not in ("lan", "online"):
                v["ev"] = self._ev_of(v)
        self._c = {}

    def _ev_of(self, v):
        x = (getattr(self.S, "team", None) or {}).get(v["t1"])
        if not x:
            return None
        d0 = _ord(v["date"])
        for g in x[0]:
            if g.get("opp") == v["t2"] and g.get("ev") in ("lan", "online") and abs((_ord(g["date"]) or 0) - d0) <= 1:
                return g["ev"]
        return None

    # ---- pool
    def pool(self, D):
        pv = [v for v in self.V if v["date"] < D and len(v["pool"]) == 7]
        if pv:
            return pv[-1]["pool"]
        return list(self.S.pool(D))

    # ---- per-team counts
    def _counts(self, t, D, ev, pool):
        key = (t, D, ev, tuple(pool))
        if key in self._c:
            return self._c[key]
        P = self.P
        d0 = _ord(D)
        lo = d0 - P["veto_days"]
        lam = math.log(2) / P["hl"]
        pk, bn, npk, nbn = {}, {}, 0.0, 0.0
        for v in self.V:
            if v["date"] >= D:
                break
            od = _ord(v["date"])
            if od < lo or t not in (v["t1"], v["t2"]) or (ev and v.get("ev") != ev):
                continue
            w = math.exp(-lam * (d0 - od))
            for a, tm, mp, _ in v["steps"]:
                if tm != t or mp not in pool:
                    continue
                if a == "pick":
                    pk[mp] = pk.get(mp, 0) + w; npk += w
                elif a == "ban":
                    bn[mp] = bn.get(mp, 0) + w; nbn += w
        pl, npl = {}, 0.0
        lo_s = _ord_to_iso_safe(d0 - P["veto_days"])
        for g in self.S.team_prior_maps(t, D):
            if g["date"] < lo_s or g.get("map") not in pool or (ev and g.get("ev") != ev):
                continue
            n = g.get("n")
            w = 1.0 if n in (1, 2) else P["w3"]
            if not w:
                continue
            w *= math.exp(-lam * (d0 - _ord(g["date"])))
            pl[g["map"]] = pl.get(g["map"], 0) + w; npl += w
        out = (pk, npk, bn, nbn, pl, npl)
        self._c[key] = out
        return out

    def _dist(self, cnt, n, prior, k):
        return {m: (cnt.get(m, 0) + k * prior[m]) / (n + k) for m in prior}

    def team_weights(self, t, o, D, ev, pool):
        """(pick, ban) dicts over the pool for team t vs opponent o. LAN/online history shrunk toward all (k_ev)."""
        P = self.P
        u = {m: 1.0 / len(pool) for m in pool}

        def share(team):
            pl, npl = self._counts(team, D, None, pool)[4:6]
            s = self._dist(pl, npl, u, 1.5)
            if ev:
                pl, npl = self._counts(team, D, ev, pool)[4:6]
                s = self._dist(pl, npl, s, P["k_ev"])
            return s

        pk, npk, bn, nbn = self._counts(t, D, None, pool)[0:4]
        st = share(t)
        pick = self._dist(pk, npk, st, P["k_pick"])
        so = share(o) if o else u
        raw = {m: (so[m] + 1e-3) / (st[m] + 1e-3) for m in pool}
        tot = sum(raw.values())
        ban = self._dist(bn, nbn, {m: raw[m] / tot for m in pool}, P["k_ban"])
        if ev:
            pk, npk, bn, nbn = self._counts(t, D, ev, pool)[0:4]
            pick = self._dist(pk, npk, pick, P["k_ev"])
            ban = self._dist(bn, nbn, ban, P["k_ev"])
        return pick, ban

    def predict(self, t, o, D, bo=3, ev=None, confirmed=None, first=None, order=None):
        """{'slots': {slot: {map: p}}, 'played': {map: p}, 'w12': {map: p} (sums to 1), 'pool': [...], 'src'}."""
        t, o = self.tn(t), self.tn(o) if o else None
        D = str(D or "9999")[:10]
        ev = ev if ev in ("lan", "online") else None
        bo = 5 if (bo or 3) >= 5 else (1 if bo == 1 else 3)
        known = [m for m in (confirmed or []) if m]
        if known:
            slots = {i + 1: {m: 1.0} for i, m in enumerate(known)}
            return self._finish(slots, bo, "confirmed", sorted(set(known)))
        pool = self.pool(D)
        if len(pool) < 2:
            return {"slots": {}, "played": {}, "w12": {}, "pool": pool, "src": "none"}
        wa = self.team_weights(t, o, D, ev, pool)
        wb = self.team_weights(o, t, D, ev, pool) if o else ({m: 1.0 / len(pool) for m in pool},) * 2
        f = self.P["first"] if first is None else first
        if first is None and order and len(order) == 2 and o:   # (team1, team2) as bo3.gg lists the match
            if self.tn(order[1]) == t and self.tn(order[0]) == o:
                f = self.P["first_t2"]
            elif self.tn(order[0]) == t and self.tn(order[1]) == o:
                f = 1 - self.P["first_t2"]
        A = sim(pool, bo, wa, wb, self.P["sharp"])
        B = sim(pool, bo, wb, wa, self.P["sharp"])
        slots = {}
        for s in set(A) | set(B):
            slots[s] = {m: f * A.get(s, {}).get(m, 0) + (1 - f) * B.get(s, {}).get(m, 0) for m in pool}
        return self._finish(slots, bo, "pred", pool)

    @staticmethod
    def _finish(slots, bo, src, pool):
        played = {}
        for d in slots.values():
            for m, p in d.items():
                played[m] = played.get(m, 0) + p
        if bo == 1:
            w12 = dict(slots.get(1) or {})
        else:
            a, b = slots.get(1) or {}, slots.get(2) or {}
            w12 = {m: 0.5 * (a.get(m, 0) + b.get(m, 0)) for m in set(a) | set(b)}
        return {"slots": slots, "played": played, "w12": w12, "pool": pool, "src": src}


def _ord_to_iso_safe(o):
    import datetime
    try:
        return datetime.date.fromordinal(o).isoformat()
    except Exception:
        return "0000-01-01"


def sim(pool, bo, side0, side1, sharp=1.0):
    """Exact expectation over the standard veto. side = (pick, ban); side0 bans first."""
    steps = veto_steps(len(pool), bo)
    sides = (side0, side1)
    memo = {}

    def norm(w, rem):
        x = [max(0.0, w.get(m, 0.0)) ** sharp for m in rem]
        s = sum(x)
        return [v / s for v in x] if s > 0 else [1.0 / len(rem)] * len(rem)

    def rec(rem, i):
        k = (rem, i)
        if k in memo:
            return memo[k]
        out = {}
        if i >= len(steps) or not rem:
            memo[k] = out
            return out
        a, sd, slot = steps[i]
        if a == "left":
            for m in rem:
                out.setdefault(slot, {})[m] = 1.0 / len(rem)
            memo[k] = out
            return out
        pick, ban = sides[sd]
        ps = norm(pick if a == "pick" else ban, rem)
        for j, m in enumerate(rem):
            p = ps[j]
            if p <= 0:
                continue
            if a == "pick":
                out.setdefault(slot, {})
                out[slot][m] = out[slot].get(m, 0) + p
            ch = rec(rem[:j] + rem[j + 1:], i + 1)
            for s, d in ch.items():
                o = out.setdefault(s, {})
                for mm, q in d.items():
                    o[mm] = o.get(mm, 0) + p * q
        memo[k] = out
        return out

    return rec(tuple(sorted(pool)), 0)


def match_order(games, team, opp, start):
    """(team1, team2) of this match as listed in games.json (bo3.gg order), or None."""
    from grader import teq
    d0 = _ord(start)
    for g in games or []:
        a, b = g.get("team1"), g.get("team2")
        if not ((teq(a, team) and teq(b, opp)) or (teq(b, team) and teq(a, opp))):
            continue
        d = _ord(g.get("start"))
        if d0 is None or d is None or abs(d - d0) <= 1:
            return (a, b)
    return None
