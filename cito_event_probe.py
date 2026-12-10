"""One-off, read-only: does Cito have map vetoes, event standings / brackets, and half scores? Prints keys and short samples."""
import json, cito_api


def short(x, n=1200):
    s = json.dumps(x, ensure_ascii=False, default=str)
    return s if len(s) <= n else s[:n] + "..."


def call(path, params=None):
    try:
        b = cito_api.get(path, params, tries=1)
        print("\nGET %s %s -> OK | credits left %s" % (path, params or "", cito_api.STATS.get("left")))
        return b
    except Exception as e:
        print("\nGET %s -> %s" % (path, str(e)[:160]))
        return None


def rows(b):
    if isinstance(b, list):
        return b
    if isinstance(b, dict):
        d = b.get("data", b)
        if isinstance(d, list):
            return d
        if isinstance(d, dict):
            for k in ("matches", "rows", "items", "standings", "teams", "groups"):
                if isinstance(d.get(k), list):
                    return d[k]
    return []


RECENT = []
print("==== VETO")
for path in ("/cs2/matches/upcoming", "/cs2/matches/recent"):
    ms = rows(call(path, {"limit": 25}))
    with_v = [m for m in ms if m.get("vetoOrder")]
    print("   %d matches, %d with vetoOrder; vetoStatus values: %s" % (len(ms), len(with_v), sorted({str(m.get("vetoStatus")) for m in ms})))
    for m in with_v[:2]:
        print("   %s vs %s %s | vetoStatus %s | vetoOrder %s" % (m.get("team1Name"), m.get("team2Name"), str(m.get("startsAt"))[:16], m.get("vetoStatus"), short(m.get("vetoOrder"), 900)))
    if path.endswith("recent") and ms:
        RECENT = ms

print("\n==== EVENTS")
ev = None
for m in RECENT[:25]:
    if m.get("eventId"):
        ev = m["eventId"]
        print("   event from recent:", ev, m.get("eventName"), m.get("eventSlug"))
        break
if ev:
    for tail in ("", "/standings", "/brackets", "/bracket", "/stages", "/groups", "/teams", "/matches"):
        b = call("/cs2/events/%s%s" % (ev, tail))
        if b is not None:
            d = b.get("data") if isinstance(b, dict) else b
            print("   top:", list(d.keys())[:40] if isinstance(d, dict) else type(d).__name__, "| rows:", len(rows(b)))
            print("   sample:", short(d, 1500))

print("\n==== HALVES (finished match maps)")
for m in RECENT[:5]:
    mid = m.get("id") or m.get("matchId")
    if not mid:
        continue
    for x in rows(call("/cs2/matches/%s/maps" % mid))[:2]:
        print("   map %s %s: %s-%s | halves %s / %s | rounds %s" % (x.get("mapNumber"), x.get("mapName"), x.get("team1Score"), x.get("team2Score"),
                                                                   x.get("team1Halves"), x.get("team2Halves"), x.get("durationRounds")))
    break
print("\ncalls:", cito_api.STATS)
