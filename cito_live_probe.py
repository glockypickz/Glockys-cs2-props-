"""One-off: what does Cito give for a LIVE match? Lists /cs2/live, then for each live match reads its sub-resources and a few
likely per-match paths, printing keys and a short sample (player rows: kills / headshots?). Read-only; the key is never printed."""
import json, cito_api


def short(x, n=900):
    s = json.dumps(x, ensure_ascii=False, default=str)
    return s if len(s) <= n else s[:n] + "..."


def call(path, params=None):
    try:
        b = cito_api.get(path, params, tries=1)
        print("\nGET %s -> OK | credits left %s" % (path, cito_api.STATS.get("left")))
        return b
    except Exception as e:
        print("\nGET %s -> %s" % (path, str(e)[:200]))
        return None


def rows(b):
    if isinstance(b, list):
        return b
    if isinstance(b, dict):
        d = b.get("data", b)
        if isinstance(d, list):
            return d
        if isinstance(d, dict):
            for k in ("matches", "live", "players", "playerStats", "stats", "rows", "items"):
                if isinstance(d.get(k), list):
                    return d[k]
    return []


b = call("/cs2/live")
lv = rows(b)
print("live matches:", len(lv))
for m in lv[:3]:
    mid = m.get("matchId") or m.get("id")
    print("\n==== %s vs %s (%s)" % (m.get("team1Name"), m.get("team2Name"), mid))
    print("keys:", list(m.keys()))
    print("raw:", short({k: v for k, v in m.items() if k not in ("odds", "h2hOdds", "streams", "streamLinks", "event")}, 2500))
    subs = m.get("availableSubresources")
    print("availableSubresources:", short(subs, 1500))
    paths = []
    if isinstance(subs, dict):
        paths += [v for v in subs.values() if isinstance(v, str) and v.startswith("/")]
        paths += ["/cs2/matches/%s/%s" % (mid, k) for k, v in subs.items() if v and not (isinstance(v, str) and v.startswith("/"))]
    elif isinstance(subs, list):
        for s in subs:
            if isinstance(s, str):
                paths.append(s if s.startswith("/") else "/cs2/matches/%s/%s" % (mid, s))
            elif isinstance(s, dict):
                p = s.get("path") or s.get("href") or s.get("url") or s.get("name")
                if p:
                    paths.append(p if str(p).startswith("/") else "/cs2/matches/%s/%s" % (mid, p))
    for t in ("player-stats", "live", "scoreboard", "maps", "rounds"):
        paths.append("/cs2/matches/%s/%s" % (mid, t))
    paths.append("/cs2/live/%s" % mid)
    for p in list(dict.fromkeys(paths))[:12]:
        p = p.replace("/api/v1", "")
        r = call(p)
        if r is None:
            continue
        rs = rows(r)
        d = r.get("data") if isinstance(r, dict) else None
        print("   top keys:", list(d.keys())[:40] if isinstance(d, dict) else type(d).__name__, "| rows:", len(rs))
        if rs:
            print("   row keys:", list(rs[0].keys())[:50] if isinstance(rs[0], dict) else rs[0])
            print("   row sample:", short(rs[0], 900))
        else:
            print("   sample:", short(r, 1200))
print("\ncalls:", cito_api.STATS)
