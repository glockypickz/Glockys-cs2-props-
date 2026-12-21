"""Grader check + auto-tune, every 12 hours (.github/workflows/tune.yml: about 4:47 AM and 4:47 PM Central).

1. Report: why the picks settled since the last check won or lost (Over/Under, stat, LAN/online, long or overtime matches, blowouts,
   worst teams and matches, biggest misses). Saved to tune_report.json (admin only: the Worker hides it from customers).
2. Tune: picks the live projection cut (grader.PROJ_SHRINK = model.js PROJ_SHRINK) that would have hit most often
   over the last WINDOW days of settled live picks, newer days counting more (half-life HALF_LIFE days), scores
   smoothed over neighbouring values so one lucky value cannot win. Safety limits:
     - needs MIN_PICKS settled picks in the window, else no change
     - changes only when the best value beats the current one by MARGIN (hit rate)
     - moves at most STEP per check (two checks a day), and stays between LO and HI
   When it changes, grader.py and model.js get the new value (they must match) and fetch_lines.REGRADE_TAG becomes
   "tune-<value>", so every prop that has not started is regraded once at the next hourly lines run. Started and
   settled picks are never touched. Replay Nov 28 - Dec 10 2026 (4,814 settled picks): 51.3% vs 49.6% live.
3. Team strength (grader.TEAM_STR = model.js TEAM_STR): projection * (1 + t * (2 * win chance - 1)) per stat, win chance
   from grader.pwin (Elo + rank). Fitted on the window minus the last HOLD days, then checked on those HOLD days it never
   saw. It moves toward the fitted value (at most TS_STEP per check) only when that beats the current value on the
   held-out days by TS_MARGIN with at least TS_MIN_HOLD picks, and steps back toward 0 when 0 does better there. 0 = off.
   Replay Nov 29 - Dec 10 2026: no gain (51.4% vs 51.6%), so it starts off and turns on only if results say so.
Run with --dry-run to print the report and decision without writing anything.
"""
import datetime, json, re, sys
from collections import defaultdict

WINDOW, HALF_LIFE, MIN_PICKS, MARGIN, STEP, LO, HI = 21, 7.0, 600, 0.005, 0.02, 0.90, 1.00   # range: grader tests pass across it
HOLD, TS_STEP, TS_MARGIN, TS_MIN_HOLD, TS_MAX = 4, 0.03, 0.01, 150, 0.15
TSG = [round(0.03 * i, 2) for i in range(int(round(TS_MAX / 0.03)) + 1)]
TS_SRC = {"grader.py": r'^(TEAM_STR = )(\{[^}]*\})', "model.js": r'^(var TEAM_STR=)(\{[^}]*\})(;)'}
KS = [round(LO + 0.01 * i, 2) for i in range(int(round((HI - LO) / 0.01)) + 1)]
# Owner hold (Dec 18, 2026): the projection cut stays where it is until the owner says otherwise. The check still runs,
# reports the best cut and tunes team strength; only the cut is held. Set to False to let the rule move it again.
CUT_HOLD = True
CT = datetime.timezone(datetime.timedelta(hours=-6))   # Central, fixed UTC-6 (same as the site's Track Record)
SRC = {"grader.py": r"^(PROJ_SHRINK = )([0-9.]+)", "model.js": r"^(var PROJ_SHRINK=)([0-9.]+)(;)"}


def cday(s):
    return datetime.datetime.fromisoformat(str(s).replace("Z", "+00:00")).astimezone(CT).date()


def current_shrink():
    m = re.search(SRC["grader.py"], open("grader.py", encoding="utf-8").read(), re.M)
    return float(m.group(2))


def settled(hist, model):
    out = []
    for e in hist:
        lk, r = e.get("lock"), e.get("result")
        if not lk or lk.get("model") != model or not isinstance(r, dict) or r.get("act") is None or r.get("outcome") == "void":
            continue
        try:
            act, line = float(r["act"]), float(lk["line"])
        except (TypeError, ValueError, KeyError):
            continue
        if act == line:
            continue
        raw = lk.get("proj_raw", lk.get("proj"))
        if raw is None:
            continue
        out.append({"e": e, "lk": lk, "day": cday(e["start"]), "raw": float(raw), "line": line, "act": act,
                    "hit": (act > line) == (lk.get("pick") == "OVER")})
    return out


def scores(rows, today):
    raw = {}
    for k in KS:
        w = h = 0.0
        for x in rows:
            wt = 0.5 ** ((today - x["day"]).days / HALF_LIFE)
            w += wt
            h += wt * ((x["act"] > x["line"]) == (x["raw"] * k > x["line"]))
        raw[k] = h / w if w else 0.0
    sm = {}
    for k in KS:
        near = [raw[j] for j in KS if abs(j - k) <= 0.0201]
        sm[k] = sum(near) / len(near)
    return raw, sm


def decide(rows, today, cur):
    win = [x for x in rows if today - datetime.timedelta(days=WINDOW) <= x["day"] <= today]   # settled picks only, today's included
    d = {"window_days": WINDOW, "picks": len(win), "from": cur, "to": cur, "best": None, "changed": False}
    if len(win) < MIN_PICKS:
        d["why"] = "only %d settled picks in the last %d days (need %d): no change" % (len(win), WINDOW, MIN_PICKS)
        return d
    raw, sm = scores(win, today)
    best = max(KS, key=lambda k: (sm[k], -abs(k - cur)))
    curk = min(KS, key=lambda k: abs(k - cur))
    d.update(best=best, best_hit=round(100 * sm[best], 1), cur_hit=round(100 * sm[curk], 1),
             table=[[k, round(100 * sm[k], 1)] for k in KS])
    if sm[best] - sm[curk] < MARGIN:
        d["why"] = "best cut %d%% would hit %.1f%% vs %.1f%% now: less than %.1f points better, no change" % (
            round(100 * (1 - best)), 100 * sm[best], 100 * sm[curk], 100 * MARGIN)
        return d
    new = round(min(HI, max(LO, cur + max(-STEP, min(STEP, best - cur)))), 2)
    d.update(to=new, changed=new != cur)
    d["why"] = "best cut %d%% would hit %.1f%% vs %.1f%% now (last %d days, %d picks): moving %d%% -> %d%%" % (
        round(100 * (1 - best)), 100 * sm[best], 100 * sm[curk], WINDOW, len(win), round(100 * (1 - cur)), round(100 * (1 - new)))
    return d


def current_ts():
    m = re.search(TS_SRC["grader.py"], open("grader.py", encoding="utf-8").read(), re.M)
    return {k: float(v) for k, v in json.loads(m.group(2)).items()}


def add_pwin(rows, gr):
    """Win chance of the pick's own team (grader.pwin, as the live grade sees it) and the projection before team strength."""
    for x in rows:
        e = x["e"]
        x["st"] = "hs" if "head" in str(e.get("stat", "")).lower() else "kills"
        x["pw"] = None
        if gr is None or "+" in e.get("player", "") or not e.get("team") or not e.get("opponent"):
            continue
        try:
            x["pw"] = gr.pwin(e["team"], e["opponent"], str(e["start"])[:10])
        except Exception:
            continue
        ts = x["lk"].get("team_str") or {}
        x["base"] = x["raw"] / float(ts.get("mult") or 1.0)


def decide_ts(rows, today, k, cur):
    """Per stat: fit t on the window minus the last HOLD days, check on those HOLD days. See the module docstring."""
    out = {"hold_days": HOLD, "from": dict(cur), "to": dict(cur), "changed": False, "stats": {}}
    lo = today - datetime.timedelta(days=WINDOW)
    cut = today - datetime.timedelta(days=HOLD)
    def hit(x, t):
        return (x["act"] > x["line"]) == (x["base"] * k * (1 + t * (2 * x["pw"] - 1)) > x["line"])
    whys = []
    for st in ("kills", "hs"):
        rs = [x for x in rows if x.get("pw") is not None and x["st"] == st and lo <= x["day"] <= today]
        tr = [x for x in rs if x["day"] <= cut]
        ho = [x for x in rs if x["day"] > cut]
        c = cur.get(st, 0.0)
        info = {"train": len(tr), "held_out": len(ho), "from": c, "to": c}
        out["stats"][st] = info
        if len(tr) < MIN_PICKS // 2 or not ho:
            info["why"] = "not enough picks"
            whys.append("%s: not enough picks" % st)
            continue
        def tscore(t):
            w = h = 0.0
            for x in tr:
                wt = 0.5 ** ((cut - x["day"]).days / HALF_LIFE)
                w += wt
                h += wt * hit(x, t)
            return h / w
        sc = {t: tscore(t) for t in TSG}
        best = max(TSG, key=lambda t: (sc[t], -abs(t - c)))
        hh = lambda t: sum(hit(x, t) for x in ho) / len(ho)
        hb, hc, h0 = hh(best), hh(c), hh(0.0)
        info.update(best=best, held_hit_best=round(100 * hb, 1), held_hit_now=round(100 * hc, 1), held_hit_off=round(100 * h0, 1))
        new = c
        if best != c and len(ho) >= TS_MIN_HOLD and hb - hc >= TS_MARGIN:
            new = round(c + max(-TS_STEP, min(TS_STEP, best - c)), 2)
            info["why"] = "fitted %.2f beat %.2f on the last %d days it did not train on (%.1f%% vs %.1f%%, %d picks)" % (best, c, HOLD, 100 * hb, 100 * hc, len(ho))
        elif c > 0 and h0 - hc >= TS_MARGIN / 2:
            new = round(max(0.0, c - TS_STEP), 2)
            info["why"] = "off did better than %.2f on the last %d days (%.1f%% vs %.1f%%): stepping down" % (c, HOLD, 100 * h0, 100 * hc)
        else:
            info["why"] = "no clear gain on the last %d days (fitted %.2f: %.1f%%, now %.2f: %.1f%%, %d picks): no change" % (HOLD, best, 100 * hb, c, 100 * hc, len(ho))
        info["to"] = new
        out["to"][st] = new
        whys.append("%s: %s" % ("Kills" if st == "kills" else "Headshots", info["why"]))
    out["changed"] = out["to"] != out["from"]
    out["why"] = "; ".join(whys)
    return out


def write_ts(ts):
    txt = '{"kills": %.2f, "hs": %.2f}' % (ts["kills"], ts["hs"])
    for f, pat in TS_SRC.items():
        s = open(f, encoding="utf-8").read()
        s2, n = re.subn(pat, lambda m: m.group(1) + txt + (m.group(3) if m.lastindex >= 3 else ""), s, count=1, flags=re.M)
        assert n == 1, f
        open(f, "w", encoding="utf-8").write(s2)


def write_tag(k, ts):
    tag = "tune-%.2f-t%.2f-%.2f" % (k, ts["kills"], ts["hs"])
    m1 = re.search(r"^MAP1_SHRINK = ([0-9.]+)", open("grader.py", encoding="utf-8").read(), re.M)
    if m1:
        tag += "-m1-%.2f" % float(m1.group(1))
    hl = re.search(r"^HIGH_LINE_SHRINK = ([0-9.]+)", open("grader.py", encoding="utf-8").read(), re.M)
    if hl:
        tag += "-hl-%.2f" % float(hl.group(1))
    kl = re.search(r"^KILLS_LOW_LIFT = ([0-9.]+)", open("grader.py", encoding="utf-8").read(), re.M)
    if kl:
        tag += "-kl-%.2f" % float(kl.group(1))
    hh = re.search(r"^HS_HIGH_SHRINK = ([0-9.]+)", open("grader.py", encoding="utf-8").read(), re.M)
    if hh:
        tag += "-hh-%.2f" % float(hh.group(1))
    pc = re.search(r"^PACE_BOOST = ([0-9.]+)", open("grader.py", encoding="utf-8").read(), re.M)
    if pc:
        tag += "-pc-%.2f" % float(pc.group(1))
    od = re.search(r"^ODDS_STR = ([0-9.]+)", open("grader.py", encoding="utf-8").read(), re.M)
    if od:
        tag += "-od-%.2f" % float(od.group(1))
    ms = re.search(r"^MIN_SERIES = ([0-9]+)", open("grader.py", encoding="utf-8").read(), re.M)
    if ms:
        tag += "-min%d" % int(ms.group(1))
    s = open("fetch_lines.py", encoding="utf-8").read()
    s2, n = re.subn(r'^REGRADE_TAG = "[^"]*"', 'REGRADE_TAG = "%s"' % tag, s, count=1, flags=re.M)
    assert n == 1
    open("fetch_lines.py", "w", encoding="utf-8").write(s2)
    return tag


def series_rounds(players):
    """(team, opponent, date) -> total rounds over Maps 1+2, from the per-map logs."""
    from grader import tn
    by = defaultdict(dict)
    for p in players:
        for l in p.get("logs", []):
            if l.get("n") in (1, 2) and l.get("rd"):
                by[(tn(p.get("team")), tn(l.get("opp")), str(l.get("date", ""))[:10])][l["n"]] = (l["rd"], l.get("rw"))
    out = {}
    for k, m in by.items():
        if 1 in m and 2 in m:
            out[k] = {"rounds": m[1][0] + m[2][0], "maps": [m[1], m[2]]}
    return out


def wl(rs):
    w = sum(1 for x in rs if x["hit"])
    return {"w": w, "l": len(rs) - w, "pct": round(100 * w / len(rs), 1) if rs else None}


def report(rows, since, now, players):
    """Picks settled after `since` (the last check), else matches that started in the last 24 hours."""
    from grader import tn
    def settled_at(x):
        try:
            return datetime.datetime.fromisoformat(str(x["e"]["result"].get("settled_at")).replace("Z", "+00:00"))
        except Exception:
            return None
    if since is not None:
        rs = [x for x in rows if settled_at(x) and settled_at(x) > since]
    else:
        lo = now - datetime.timedelta(hours=24)
        rs = [x for x in rows if lo <= datetime.datetime.fromisoformat(x["e"]["start"].replace("Z", "+00:00")) <= now]
    days = sorted({x["day"] for x in rs})
    rep = {"since": since.isoformat(timespec="minutes") if since else None, "day": days[-1].isoformat() if days else None,
           "days": [d.isoformat() for d in days], "record": wl(rs)}
    if not rs:
        return rep
    sr = series_rounds(players) if players else {}

    def grp(key, minn=1):
        g = defaultdict(list)
        for x in rs:
            k = key(x)
            if k is not None:
                g[k].append(x)
        out = []
        for k, v in g.items():
            if len(v) >= minn:
                r = wl(v)
                r.update(k=k, n=len(v), vs_proj=round(sum(x["act"] - float(x["lk"]["proj"]) for x in v) / len(v), 1))
                out.append(r)
        return sorted(out, key=lambda r: -r["n"])

    for x in rs:
        e = x["e"]
        info = sr.get((tn(e.get("team", "").split(" + ")[0]), tn(e.get("opponent")), str(cday(e["start"]))))
        if not info:   # the stats day can be the UTC date
            info = sr.get((tn(e.get("team", "").split(" + ")[0]), tn(e.get("opponent")), str(e["start"])[:10]))
        x["rounds"] = info["rounds"] if info else None
        x["blow"] = None
        if info:
            diffs = [abs(rw - (rd - rw)) for rd, rw in info["maps"] if rw is not None]
            x["blow"] = bool(diffs) and max(diffs) >= 8
    rep["side"] = grp(lambda x: x["lk"].get("pick"))
    rep["stat"] = grp(lambda x: str(x["e"].get("stat")) + " · " + str(x["e"].get("period") or "Maps 1-2"))
    rep["grade"] = grp(lambda x: x["lk"].get("grade"))
    rep["ev"] = grp(lambda x: {"lan": "LAN", "online": "Online"}.get(x["lk"].get("ev"), "Unknown"))
    rep["length"] = grp(lambda x: None if x["rounds"] is None else
                        ("Long (50+ rounds, overtime likely)" if x["rounds"] >= 50 else "Normal (40-49 rounds)" if x["rounds"] >= 40 else "Short (under 40 rounds)"))
    rep["blowout"] = grp(lambda x: None if x["blow"] is None else ("Had a blowout map (13-5 or wider)" if x["blow"] else "No blowout map"))
    rep["match"] = grp(lambda x: " vs ".join(sorted([x["e"]["team"].split(" + ")[0], x["e"]["opponent"]])), 3)
    rep["team"] = sorted(grp(lambda x: x["e"]["team"], 3), key=lambda r: r["pct"])[:6]
    rep["misses"] = [{"player": x["e"]["player"], "team": x["e"]["team"], "opp": x["e"]["opponent"], "stat": x["e"]["stat"],
                      "pick": x["lk"].get("pick"), "grade": x["lk"].get("grade"), "line": x["line"], "proj": x["lk"].get("proj"),
                      "act": x["act"], "rounds": x["rounds"]}
                     for x in sorted([x for x in rs if not x["hit"]], key=lambda x: -abs(x["act"] - x["line"]))[:10]]
    notes = []
    sides = {r["k"]: r for r in rep["side"]}
    if sides.get("UNDER") and sides["UNDER"]["n"] >= 0.75 * len(rs):
        notes.append("%d%% of picks were Unders and they went %d-%d." % (round(100 * sides["UNDER"]["n"] / len(rs)), sides["UNDER"]["w"], sides["UNDER"]["l"]))
    if sides.get("OVER") and sides["OVER"]["n"] >= 0.75 * len(rs):
        notes.append("%d%% of picks were Overs and they went %d-%d." % (round(100 * sides["OVER"]["n"] / len(rs)), sides["OVER"]["w"], sides["OVER"]["l"]))
    for r in rep["length"]:
        if r["k"].startswith("Long") and r["n"] >= 5:
            notes.append("Long/overtime series: %d picks went %d-%d, results %+.1f vs projection." % (r["n"], r["w"], r["l"], r["vs_proj"]))
    for r in rep["blowout"]:
        if r["k"].startswith("Had") and r["n"] >= 5:
            notes.append("Series with a blowout map: %d picks went %d-%d." % (r["n"], r["w"], r["l"]))
    for r in rep["match"]:
        if r["n"] >= 8 and r["pct"] is not None and r["pct"] <= 30:
            notes.append("%s sank %d picks (%d-%d)." % (r["k"], r["l"], r["w"], r["l"]))
    allb = sum(x["act"] - float(x["lk"]["proj"]) for x in rs) / len(rs)
    notes.append("Results came in %+.1f vs the grader's projection on average." % allb)
    rep["notes"] = notes
    return rep


def write_value(new):
    tag = "tune-%.2f" % new
    for f, pat in SRC.items():
        s = open(f, encoding="utf-8").read()
        s2, n = re.subn(pat, lambda m: m.group(1) + ("%.2f" % new) + (m.group(3) if m.lastindex >= 3 else ""), s, count=1, flags=re.M)
        assert n == 1, f
        open(f, "w", encoding="utf-8").write(s2)
    s = open("fetch_lines.py", encoding="utf-8").read()
    s2, n = re.subn(r'^REGRADE_TAG = "[^"]*"', 'REGRADE_TAG = "%s"' % tag, s, count=1, flags=re.M)
    assert n == 1
    open("fetch_lines.py", "w", encoding="utf-8").write(s2)
    return tag


def main(argv):
    dry = "--dry-run" in argv
    import grader
    hist = json.load(open("lines_history.json", encoding="utf-8"))
    hist = hist["entries"] if isinstance(hist, dict) else hist
    try:
        players = grader.decode_players(json.load(open("players.json", encoding="utf-8"))).get("players", [])
    except Exception as ex:
        print("players.json not read:", ex)
        players = []
    now = datetime.datetime.now(CT)
    today = now.date()
    rows = settled(hist, grader.MODEL_VERSION)
    cur = current_shrink()
    dec = decide(rows, today, cur)
    if CUT_HOLD and "--set" not in argv and dec["changed"]:   # owner hold: report what the rule wants, change nothing
        dec.update(to=cur, changed=False, why="Held at %d%% by the owner (Dec 18, 2026). The rule would have moved to %d%%: %s" % (
            round(100 * (1 - cur)), round(100 * (1 - dec["to"])), dec["why"]))
    if "--set" in argv:   # owner-approved value: skip the step limit once (the rule still reports what it would do)
        v = round(float(argv[argv.index("--set") + 1]), 2)
        assert LO <= v <= HI, v
        rule_to = dec["to"]
        dec.update(to=v, changed=v != cur, why="Set by hand to %d%% after reviewing the last day's losses. The daily rule alone would have moved to %d%% today (it moves at most %d points a day); the best cut over the last %d days is %s." % (
            round(100 * (1 - v)), round(100 * (1 - rule_to)), round(100 * STEP), WINDOW,
            "%d%% (%.1f%% vs %.1f%% at the old cut)" % (round(100 * (1 - dec["best"])), dec["best_hit"], dec["cur_hit"]) if dec.get("best") is not None else "not known yet"))
    gr = None
    try:
        d = grader.load_players("players.json")
        gr = grader.Grader(d.get("players", []), d.get("ranks") or {}, strength=grader.load_strength())
    except Exception as ex:
        print("grader not built, team strength not checked:", ex)
    add_pwin(rows, gr)
    tsd = decide_ts(rows, today, dec["to"], current_ts())
    try:
        old = json.load(open("tune_report.json", encoding="utf-8"))
    except Exception:
        old = {}
    try:
        since = datetime.datetime.fromisoformat(old["updated"]) if old.get("updated") else None
    except Exception:
        since = None
    rep = report(rows, since, now, players)
    histlog = old.get("history", [])   # one entry per check (two a day)
    entry = {"date": today.isoformat(), "at": now.isoformat(timespec="minutes"), "from": dec["from"], "to": dec["to"], "changed": dec["changed"], "picks": dec["picks"],
             "why": dec["why"], "yesterday": rep.get("record"), "manual": "--set" in argv,
             "ts_from": tsd["from"], "ts_to": tsd["to"], "ts_why": tsd["why"]}
    out = {"updated": now.isoformat(timespec="seconds"), "model": grader.MODEL_VERSION, "rule": {
        "window_days": WINDOW, "half_life_days": HALF_LIFE, "min_picks": MIN_PICKS, "margin_pts": 100 * MARGIN,
        "max_step": STEP, "range": [LO, HI]}, "decision": dec, "team_strength": tsd, "yesterday": rep, "history": ([entry] + histlog)[:120]}
    print(json.dumps({"team_strength": tsd}, indent=1))
    print(json.dumps({"decision": {k: v for k, v in dec.items() if k != "table"}, "notes": rep.get("notes"), "record": rep.get("record")}, indent=1))
    if dry:
        return
    if dec["changed"]:
        write_value(dec["to"])
    if tsd["changed"]:
        write_ts(tsd["to"])
    if dec["changed"] or tsd["changed"]:
        out["decision"]["regrade_tag"] = write_tag(dec["to"], tsd["to"])
    json.dump(out, open("tune_report.json", "w", encoding="utf-8"), indent=1)


if __name__ == "__main__":
    main(sys.argv[1:])
