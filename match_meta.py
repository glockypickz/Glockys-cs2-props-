"""One-off backfill (re-runnable): tournament details for every bo3.gg match already in players.json.

Pages bo3.gg's finished CS2 match list newest first (the same /matches request and helper the daily update uses,
100 per page, no game stats) back to the oldest match we hold, and keeps the matches whose id is in players.json.
Writes match_meta.json:
  {"updated", "keys": {...sample field names...},
   "t": {tournament id: {name, tier, tier_rank, event_type, prize..., start/end dates when present}},
   "m": {match id: [tournament id, {stage-like fields of the match}]}}
Nothing else is changed. Used by tournament backtests (does a player's output change with the event's importance?)."""
import asyncio, json, sys, datetime
import aiohttp
import update_data as U

STAGE_HINTS = ("stage", "round", "bracket", "playoff", "group", "phase", "type", "bo_type", "tier")

def scal(d):
    return {k: v for k, v in (d or {}).items() if isinstance(v, (str, int, float, bool)) or v is None}

async def main():
    import grader
    D = grader.load_players("players.json")
    # Incremental: keep what match_meta.json already has; only look up matches from the last 14 days it lacks.
    try:
        old = json.load(open("match_meta.json", encoding="utf-8"))
    except Exception:
        old = {"t": {}, "m": {}}
    full = "--full" in sys.argv or not old.get("m")
    cut = (datetime.datetime.utcnow() - datetime.timedelta(days=14)).strftime("%Y-%m-%d")
    want, oldest, dates = set(), "9999", {}
    for p in D["players"]:
        for l in p["logs"]:
            if isinstance(l.get("mid"), int) and l["mid"] > 0:
                dates[l["mid"]] = str(l["date"])[:10]
                if str(l["mid"]) in old["m"] and not full:
                    continue
                if not full and dates[l["mid"]] < cut:
                    continue
                want.add(l["mid"]); oldest = min(oldest, dates[l["mid"]])
    print("matches to describe:", len(want), "oldest", oldest)
    U.SEM = asyncio.Semaphore(2)
    T = {} if full else dict(old.get("t") or {})
    M = {} if full else dict(old.get("m") or {})
    keys = {} if full else (old.get("keys") or {})
    if not want:
        print("nothing new to look up")
    before, pages = None, 0
    async with aiohttp.ClientSession(headers=U.H, timeout=aiohttp.ClientTimeout(total=60)) as s:
        while True:
            q = {"page[offset]": 0, "page[limit]": 100, "sort": "-start_date",
                 "filter[matches.status][in]": "finished", "filter[matches.discipline_id][eq]": 1, "with": "tournament"}
            if before:
                q["filter[matches.start_date][lt]"] = before
            d = await U.get(s, "/matches", q)
            res = d.get("results") or []
            pages += 1
            if not res or not want:
                break
            if not keys:
                keys = {"match": sorted(res[0].keys()), "tournament": sorted((res[0].get("tournament") or {}).keys())}
                print("match keys:", keys["match"]); print("tournament keys:", keys["tournament"])
                print("sample tournament:", json.dumps(scal(res[0].get("tournament")))[:800])
            for m in res:
                if m.get("id") in want:
                    t = m.get("tournament") or {}
                    tid = t.get("id")
                    if tid is not None and str(tid) not in T:
                        T[str(tid)] = scal(t)
                    M[str(m["id"])] = [tid, {k: v for k, v in scal(m).items() if any(h in k for h in STAGE_HINTS)}]
            before = res[-1].get("start_date")
            if pages % 20 == 0:
                print("page", pages, "reached", str(before)[:10], "matched", len(M), "/", len(want))
            if not before or before[:10] < oldest or all(str(x) in M for x in want):
                break
    out = {"updated": datetime.datetime.utcnow().strftime("%Y-%m-%dT%H:%M:%SZ"), "keys": keys, "t": T, "m": M}
    json.dump(out, open("match_meta.json", "w", encoding="utf-8"), separators=(",", ":"))
    # Slim copy for the website's grade screen: match -> tournament for the last 120 days, plus name/prize/tier.
    c120 = (datetime.datetime.utcnow() - datetime.timedelta(days=120)).strftime("%Y-%m-%d")
    sm, st = {}, {}
    for mid, v in M.items():
        if v and v[0] is not None and dates.get(int(mid), "0") >= c120:
            sm[mid] = v[0]
            t = T.get(str(v[0])) or {}
            st[str(v[0])] = {"n": t.get("name"), "p": t.get("prize"), "tr": t.get("tier_rank"), "tier": t.get("tier")}
    json.dump({"updated": out["updated"], "m": sm, "t": st}, open("tour.json", "w", encoding="utf-8"), separators=(",", ":"))
    print("tour.json:", len(sm), "matches", len(st), "tournaments")
    print("pages", pages, "requests", U.REQ["n"], "tournaments", len(T), "matches described", len(M), "of", len(want))
    tr = {}
    for tid, info in T.items():
        tr[info.get("tier_rank")] = tr.get(info.get("tier_rank"), 0) + 1
    print("tournaments by tier_rank:", sorted(tr.items(), key=lambda x: str(x[0])))

asyncio.run(main())
