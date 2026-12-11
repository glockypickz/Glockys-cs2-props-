"""Saves every CS2 map veto Cito has given us into map_pool.json, so the site can show which maps each team picks and bans most
and estimate the veto for an upcoming match. Reads the saved Cito replies in cito_cache/ only: it never calls the Cito API.
Keeps old vetoes even after cito_cache drops them (up to KEEP_DAYS)."""
import datetime, glob, json, os

KEEP_DAYS = 150
OUT = "map_pool.json"
ACT = {"ban": "b", "pick": "p", "decider": "d", "leftover": "d", "left over": "d", "remain": "d"}


def rows_from_cache():
    out = {}
    for f in glob.glob("cito_cache/*.json"):
        try:
            d = json.load(open(f, encoding="utf-8"))
        except Exception:
            continue
        stack = [d.get("body", d) if isinstance(d, dict) else d]
        while stack:
            o = stack.pop()
            if isinstance(o, dict):
                if o.get("vetoOrder") and o.get("team1Name") and o.get("team2Name"):
                    out[str(o.get("id") or o.get("matchId"))] = o
                stack.extend(o.values())
            elif isinstance(o, list):
                stack.extend(o)
    return out


def compact(m):
    t1, t2 = m.get("team1Id"), m.get("team2Id")
    v = []
    for s in sorted([s for s in m["vetoOrder"] if isinstance(s, dict)], key=lambda s: s.get("order") or 0):
        a = ACT.get(str(s.get("action") or "").lower())
        mp = str(s.get("mapName") or s.get("map") or "").lower().replace("de_", "")
        if not a or not mp:
            continue
        side = 1 if s.get("teamId") and s.get("teamId") == t1 else 2 if s.get("teamId") and s.get("teamId") == t2 else 0
        if a == "p" and not side:
            a = "d"  # the last map left over, listed as a pick with no team
        if a == "b" and not side:
            return None  # no team on a pick/ban: not a real veto
        v.append([side, a, mp])
    if len(v) < 7:
        return None
    maps = []
    for g in m.get("maps") or []:
        if not isinstance(g, dict):
            continue
        s1, s2 = g.get("team1Score"), g.get("team2Score")
        if s1 is None or s2 is None or (s1 or 0) + (s2 or 0) == 0:
            continue
        maps.append([str(g.get("mapName") or "").lower().replace("de_", ""), s1, s2])
    return {"d": str(m.get("startsAt") or "")[:10], "t1": m["team1Name"], "t2": m["team2Name"], "bo": m.get("bestOf"), "v": v, "m": maps}


def main():
    old = {}
    if os.path.exists(OUT):
        try:
            old = json.load(open(OUT, encoding="utf-8")).get("matches", {})
        except Exception:
            old = {}
    added = 0
    for mid, m in rows_from_cache().items():
        c = compact(m)
        if c and (mid not in old or old[mid] != c):
            added += mid not in old
            old[mid] = c
    cut = (datetime.date.today() - datetime.timedelta(days=KEEP_DAYS)).isoformat()
    keep = {k: v for k, v in old.items() if v.get("d", "") >= cut}
    pool = {}
    for v in keep.values():
        if v.get("d", "") >= (datetime.date.today() - datetime.timedelta(days=21)).isoformat():
            for s in v["v"]:
                pool[s[2]] = pool.get(s[2], 0) + 1
    active = sorted(k for k, n in pool.items() if n >= 5)
    json.dump({"updated": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "pool": active, "matches": keep},
              open(OUT, "w", encoding="utf-8"), separators=(",", ":"))
    print(f"map_pool.json: {len(keep)} vetoes ({added} new), map pool {active}")


if __name__ == "__main__":
    main()
