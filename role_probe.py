"""Diagnostic (changes nothing): does bo3.gg have player roles (AWPer / rifler / IGL)?
Asks bo3.gg about two teams and two known players with the same client as update_data.py (about 10 requests),
prints every field name it gets back, and flags any field that looks like a role, position or AWP stat.
Run from the Actions tab: "Probe bo3 roles"."""
import asyncio, json, re, aiohttp
import update_data as U

TEAMS = ["Vitality", "MOUZ"]          # Vitality: ZywOo is the AWPer, flameZ a rifler
PLAYERS = ["ZywOo", "flameZ"]
HINT = re.compile(r"role|position|awp|sniper|rifl|igl|lurk|entry|weapon|in_game_leader", re.I)


def short(o, n=1500):
    t = json.dumps(o, ensure_ascii=False, default=str)
    return t if len(t) <= n else t[:n] + " ...[cut]"


def hints(o, path="", out=None):
    """Every key (and short string value) anywhere in o that looks like a role / AWP field."""
    out = [] if out is None else out
    if isinstance(o, dict):
        for k, v in o.items():
            p = path + "." + str(k)
            if HINT.search(str(k)) or (isinstance(v, str) and len(v) < 40 and HINT.search(v)):
                out.append("%s = %s" % (p, short(v, 160)))
            hints(v, p, out)
    elif isinstance(o, list):
        for i, v in enumerate(o[:30]):
            hints(v, "%s[%d]" % (path, i), out)
    return out


async def show(s, label, path, params=None):
    print("\n========== %s  (%s %s)" % (label, path, params or ""))
    try:
        d = await U.get(s, path, params)
    except Exception as e:
        print("failed:", e)
        return None
    first = d
    if isinstance(d, dict) and isinstance(d.get("results"), list):
        print("results:", len(d["results"]))
        first = d["results"][0] if d["results"] else {}
    elif isinstance(d, list):
        print("rows:", len(d))
        first = d[0] if d else {}
    if isinstance(first, dict):
        print("keys:", sorted(first.keys()))
    print("first:", short(first))
    h = hints(d)
    print("ROLE-LIKE FIELDS:", ("\n  " + "\n  ".join(h[:40])) if h else "none")
    return d


async def main():
    U.SEM = asyncio.Semaphore(1)  # update_data.py makes this in its own main(); one request at a time here
    async with aiohttp.ClientSession(headers=U.H) as s:
        for name in PLAYERS:
            d = await show(s, "player search " + name, "/players", {"page[limit]": 3, "filter[players.nickname][eq]": name})
            res = (d or {}).get("results") or []
            if res and res[0].get("slug"):
                await show(s, "player page " + name, "/players/" + res[0]["slug"])
        for name in TEAMS:
            d = await show(s, "team search " + name, "/teams", {"page[limit]": 3, "filter[teams.name][eq]": name})
            res = (d or {}).get("results") or []
            if res and res[0].get("slug"):
                await show(s, "team page " + name, "/teams/" + res[0]["slug"])
                await show(s, "team page + players " + name, "/teams/" + res[0]["slug"], {"with": "players"})
        # one finished match's per-player stats row: any AWP kill counts there?
        m = await U.get(s, "/matches", {"scope": "widget-matches", "page[offset]": 0, "page[limit]": 1, "sort": "-start_date",
                                        "filter[matches.status][in]": "finished", "filter[matches.discipline_id][eq]": 1, "with": "games"})
        ms = (m or {}).get("results") or []
        g = next((x for x in (ms[0].get("games") or []) if x.get("state") == "done"), None) if ms else None
        if g:
            await show(s, "players_stats row (full, before trimming)", "/games/%s/players_stats" % g["id"])
    print("\nDone. If every ROLE-LIKE FIELDS line says none, bo3.gg's API has no role data.")


if __name__ == "__main__":
    asyncio.run(main())
