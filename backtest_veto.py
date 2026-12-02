"""Backtest: how often the predicted Map 1 and the predicted Maps 1-2 pair match the maps actually played.

Compares (1) the current veto weights both graders use (scout_model.ScoutData.veto, full pool, top map / top 2),
(2) PR 55's map_pred.predict_match (if map_pred.py is importable, e.g. PYTHONPATH=<PR 55 worktree>),
(3) map_veto.VetoModel (this PR). Ground truth: bo3.gg map numbers in players.json. Only data dated strictly
before the match day is used. Read-only: writes nothing, regrades nothing.
Usage: python backtest_veto.py [SINCE] [UNTIL] [veto_history.json]
"""
import json, sys, datetime
from collections import Counter, defaultdict
from grader import Grader, load_players, load_strength, merge_cito, tn
from scout_model import ScoutData, DEF


def actual_matches(players, since, until="9999"):
    rec = {}
    for p in players:
        t = tn(p.get("team"))
        for l in p.get("logs") or []:
            mid, d, n = l.get("mid"), str(l.get("date") or ""), l.get("n")
            if mid is None or mid < 0 or not (since <= d < until) or not l.get("map") or not isinstance(n, int):
                continue
            r = rec.setdefault(mid, {"date": d, "maps": {}, "teams": Counter(), "ev": Counter()})
            r["maps"][n] = l["map"]
            if t:
                r["teams"][t] += 1
            if l.get("opp"):
                r["teams"][tn(l["opp"])] += 1
            if l.get("ev") in ("lan", "online"):
                r["ev"][l["ev"]] += 1
    out = []
    for mid, r in rec.items():
        tms = [t for t, _ in r["teams"].most_common(2)]
        if len(tms) < 2 or 1 not in r["maps"]:
            continue
        mx = max(r["maps"])
        out.append({"mid": mid, "date": r["date"], "t1": tms[0], "t2": tms[1], "m1": r["maps"][1], "m2": r["maps"].get(2),
                    "bo": 5 if mx >= 4 else (3 if mx >= 2 else 1), "ev": r["ev"].most_common(1)[0][0] if r["ev"] else None})
    return sorted(out, key=lambda x: x["date"])


def board_pairs(since):
    try:
        H = json.load(open("lines_history.json", encoding="utf-8")).get("entries") or []
    except Exception:
        return set()
    s = set()
    for e in H:
        if e.get("lock") and str(e.get("start") or "") >= since:
            s.add((frozenset((tn(e.get("team")), tn(e.get("opponent")))), str(e["start"])[:10]))
    return s


def on_board(m, bp):
    d = datetime.date.fromisoformat(m["date"])
    pr = frozenset((m["t1"], m["t2"]))
    return any((pr, (d + datetime.timedelta(days=k)).isoformat()) in bp for k in (-1, 0, 1))


def top(w, k):
    return [m for m, _ in sorted((w or {}).items(), key=lambda x: (-x[1], x[0]))[:k]]


def score(rows):
    """rows: (m, map1_pred, pair_pred, p_of_actual_map1)"""
    n1 = len(rows)
    a1 = sum(1 for m, p1, _, _ in rows if p1 == m["m1"])
    r2 = [(m, pp) for m, _, pp, _ in rows if m["m2"]]
    a2 = sum(1 for m, pp in r2 if set(pp) == {m["m1"], m["m2"]})
    ov = sum(len(set(pp) & {m["m1"], m["m2"]}) for m, pp in r2)
    return {"n_map1": n1, "map1": a1 / n1 if n1 else None, "n_pair": len(r2), "pair": a2 / len(r2) if r2 else None,
            "overlap": ov / (2 * len(r2)) if r2 else None}


def games_history(since, every=6):
    """games.json rows (team1, team2, start, bo) from git history, one per match, sampled every few commits."""
    import subprocess
    hs = subprocess.run(["git", "log", "--format=%H", "--since=" + since, "--", "games.json"], capture_output=True, text=True).stdout.split()
    out = {}
    for h in hs[::every]:
        try:
            g = json.loads(subprocess.run(["git", "show", h + ":games.json"], capture_output=True, text=True).stdout)
        except Exception:
            continue
        for x in g.get("games") or []:
            out.setdefault(x.get("id"), {k: x.get(k) for k in ("team1", "team2", "start", "bo", "ev")})
    return list(out.values())


def games_orders(since, every=6):
    """(team1, team2) per match from games.json in git history (bo3.gg order), sampled every few commits."""
    import subprocess
    hs = subprocess.run(["git", "log", "--format=%H", "--since=" + since, "--", "games.json"], capture_output=True, text=True).stdout.split()
    out = {}
    for h in hs[::every]:
        try:
            g = json.loads(subprocess.run(["git", "show", h + ":games.json"], capture_output=True, text=True).stdout)
        except Exception:
            continue
        for x in g.get("games") or []:
            a, b = tn(x.get("team1")), tn(x.get("team2"))
            out.setdefault("|".join(sorted((a, b))) + "|" + str(x.get("start"))[:10], (a, b))
    return out


def run(since="2026-11-24", until="9999", vh="veto_history.json", params=None, quiet=False, orders=None):
    d = load_players("players.json")
    pl, _ = merge_cito(d.get("players", []))
    gr = Grader(pl, d.get("ranks") or {}, strength=load_strength())
    S = ScoutData(pl, gr)
    import map_veto
    VM = map_veto.VetoModel(S, map_veto.load_vetoes(vh), params)
    try:
        import map_pred
    except Exception:
        map_pred = None
    ms = actual_matches(pl, since, until)
    orders = games_orders(since) if orders is None else orders
    bp = board_pairs(since)
    res = defaultdict(list)
    for m in ms:
        D = m["date"]
        grp = ["all", "board" if on_board(m, bp) else "offboard", "bo%d" % m["bo"], m["ev"] or "ev?"]
        w = S.veto(m["t1"], m["t2"], D, DEF) or {}
        cur = (m, (top(w, 1) or [None])[0], top(w, 2), w.get(m["m1"], 0))
        od = orders.get("|".join(sorted((m["t1"], m["t2"]))) + "|" + D)
        nw = VM.predict(m["t1"], m["t2"], D, m["bo"], m["ev"], order=od)
        s1 = nw["slots"].get(1) or {}
        new = (m, (top(s1, 1) or [None])[0], top(nw["w12"], 2), s1.get(m["m1"], 0))
        out = [("current", cur), ("new", new)]
        if map_pred:
            pp = map_pred.predict_match(S, m["t1"], m["t2"], D, m["bo"], m["ev"])
            out.append(("pr55", (m, pp["pred"].get(1), top(pp.get("w12"), 2), (pp["slot_w"].get(1) or {}).get(m["m1"], 0))))
        for name, row in out:
            for g in grp:
                res[(g, name)].append(row)
    table = {k: score(v) for k, v in res.items()}
    if not quiet:
        for g in ("all", "board", "offboard", "bo3", "bo5", "bo1", "lan", "online"):
            for name in ("current", "pr55", "new"):
                if (g, name) in table:
                    t = table[(g, name)]
                    print("%-8s %-8s n=%4d map1=%5.1f%%  pair n=%4d  pair=%5.1f%%  overlap=%5.1f%%" % (
                        g, name, t["n_map1"], 100 * (t["map1"] or 0), t["n_pair"], 100 * (t["pair"] or 0), 100 * (t["overlap"] or 0)))
    return table


def hit_backtest(since="2026-11-24", vh="veto_history.json", until="9999"):
    """Settled, locked single-player props since `since`: v1 (live) projection with the old map weights vs map_veto,
    same everything else. Pick = OVER if projection >= line. Pushes and voids skipped. Confirmed maps are NOT used
    (those files hold the played maps). Returns rows (period, ev, line, act, proj_old, proj_new)."""
    import map_veto
    from grader import is_map1
    d = load_players("players.json")
    pl, _ = merge_cito(d.get("players", []))
    gr = Grader(pl, d.get("ranks") or {}, strength=load_strength())
    gr.use_confirmed = False
    gr._games = games_history("2026-11-01")
    gr._vm = map_veto.VetoModel(gr._scout(), map_veto.load_vetoes(vh))
    H = json.load(open("lines_history.json", encoding="utf-8")).get("entries") or []
    mx = defaultdict(int)
    for p in pl:
        for l in p.get("logs") or []:
            if isinstance(l.get("n"), int) and l.get("mid") is not None:
                mx[str(l["mid"])] = max(mx[str(l["mid"])], l["n"])
    rows = []
    for e in H:
        res, lk = e.get("result") or {}, e.get("lock") or {}
        day = str(e.get("start") or "")[:10]
        if not lk or not (since <= day < until) or "+" in str(e.get("player")) or res.get("act") is None:
            continue
        if res.get("void") or res.get("outcome") in ("void", "push"):
            continue
        stl = str(e.get("stat") or "").lower()
        st = "hs" if "head" in stl else "kills" if "kill" in stl else None
        p = gr.find(e["player"], e.get("team")) if st else None
        if not p:
            continue
        ev = lk.get("ev")
        if ev not in ("lan", "online"):
            ev = gr.match_ev(e.get("team"), e.get("opponent") or "", e.get("start"))[0]
        line, act = float(lk.get("line", e["line"])), float(res["act"])
        if act == line:
            continue
        out = []
        for v2 in (0, 1):
            gr.P["veto_v2"] = v2
            dd = gr.v1_project_parts(p, st, e.get("opponent") or "", day, period=e.get("period"), ev=ev, maps=[])
            out.append(None if not dd else dd["proj"])
        if None in out:
            continue
        rows.append({"per": "Map 1" if is_map1(e.get("period")) else "Maps 1-2", "ev": ev, "book": e.get("book"),
                     "line": line, "act": act, "old": out[0], "new": out[1], "day": day, "mid": res.get("mid")})
    gr.P["veto_v2"] = 0
    return rows


def hit_table(rows):
    def hr(rs, k):
        h = [(r[k] >= r["line"]) == (r["act"] > r["line"]) for r in rs]
        return (sum(h) / len(h) if h else None), len(h)
    out = {}
    for name, f in (("all", lambda r: True), ("Map 1", lambda r: r["per"] == "Map 1"), ("Maps 1-2", lambda r: r["per"] == "Maps 1-2"),
                    ("lan", lambda r: r["ev"] == "lan"), ("online", lambda r: r["ev"] == "online")):
        rs = [r for r in rows if f(r)]
        (a, n), (b, _) = hr(rs, "old"), hr(rs, "new")
        flips = sum(1 for r in rs if (r["old"] >= r["line"]) != (r["new"] >= r["line"]))
        mae_o = sum(abs(r["old"] - r["act"]) for r in rs) / len(rs) if rs else None
        mae_n = sum(abs(r["new"] - r["act"]) for r in rs) / len(rs) if rs else None
        out[name] = {"n": n, "old": a, "new": b, "flips": flips, "mae_old": mae_o, "mae_new": mae_n}
    return out


if __name__ == "__main__":
    a = sys.argv[1:]
    run(a[0] if a else "2026-11-24", a[1] if len(a) > 1 else "9999", a[2] if len(a) > 2 else "veto_history.json")
