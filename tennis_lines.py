"""Save tennis props (PrizePicks + Underdog, from Cito) and their results, so a tennis grader can be tested later.

Completely separate from CS2: own workflow (tennis-lines.yml), own queue, own files (tennis_data/YYYY-MM.json). It never reads or
writes lines.json, lines_history.json, players.json or anything the CS2 grader, results or tuning use.

One record per app + player + stat + match: every line seen (first, latest, and each change), then the player's real number once the
match is over. Nothing is graded here. Results are only written when the match is certain; retired matches are marked, not scored.
"""
import datetime, glob, json, os, re, sys, unicodedata
import cito_api

DIR = "tennis_data"
BOOKS = ("underdog", "prizepicks")
PAGE, MAX_PAGES = 200, 10
SETTLE_AFTER_H, GIVE_UP_D, MAX_PLAYERS = 3, 6, 40     # look for a result 3 h after the start, for 6 days, at most 40 players a run
UTC = datetime.timezone.utc


def norm(s):
    s = unicodedata.normalize("NFKD", str(s or "")).encode("ascii", "ignore").decode().lower()
    return " ".join(re.findall(r"[a-z0-9]+", s))


def ts(s):
    try:
        d = datetime.datetime.fromisoformat(str(s).replace("Z", "+00:00"))
        return d if d.tzinfo else d.replace(tzinfo=UTC)
    except ValueError:
        return None


def iso(d):
    return d.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def name_of(v):
    return str((v.get("name") or v.get("full_name") or "") if isinstance(v, dict) else v or "")


def read_prop(p, book):
    """Cito prop -> plain dict, or None when it has no player, stat or line."""
    line = p.get("line", p.get("current_line"))
    who, stat = p.get("player_name") or name_of(p.get("player")), p.get("market") or p.get("stat_type")
    try:
        line = float(line)
    except (TypeError, ValueError):
        return None
    if not who or not stat:
        return None
    return {"book": str(p.get("provider") or book), "player": who, "pid": p.get("player_id") or "", "stat": str(stat), "line": line,
            "type": str(p.get("line_type") or ""), "mid": p.get("match_id") or "", "opp": p.get("opponent_name") or name_of(p.get("opponent")),
            "start": str(p.get("scheduled_at") or p.get("start_time") or p.get("starts_at") or "")}


def fetch_props(get, book):
    out, bad, off = [], [], 0
    for _ in range(MAX_PAGES):
        b = get("/tennis/odds/props", {"provider": book, "limit": PAGE, "offset": off})
        rows = ((b.get("data") or {}).get("props")) or []
        for p in rows:
            r = read_prop(p, book)
            out.append(r) if r else bad.append(p)
        off += len(rows)
        if not rows or not (b.get("meta") or {}).get("has_more"):
            break
    return out, bad


def same_match(e, r):
    if e["mid"] and r["mid"]:
        return e["mid"] == r["mid"]
    a, b = ts(e["start"]), ts(r["start"])
    if a and b:
        return abs((a - b).total_seconds()) < 86400 and (not e["opp"] or not r["opp"] or norm(e["opp"]) == norm(r["opp"]))
    return False if (a or b) else norm(e["opp"]) == norm(r["opp"])


def add_lines(entries, props, now):
    """Merge one snapshot. Lines seen after the start are ignored, so in-play lines never replace the pre-match one."""
    idx, n = {}, 0
    for e in entries:
        if not e.get("result"):
            idx.setdefault((e["book"], norm(e["player"]), e["stat"], e["type"]), []).append(e)
    snap = {}
    for r in props:
        st = ts(r["start"])
        if st and st <= now:
            continue
        k = (r["book"], norm(r["player"]), r["stat"], r["type"])
        e = next((x for x in idx.get(k, []) if same_match(x, r)), None)
        if e is None:
            e = dict({f: r[f] for f in ("book", "player", "pid", "stat", "type", "mid", "opp", "start")}, first=iso(now), lines=[])
            entries.append(e); idx.setdefault(k, []).append(e); n += 1
        for f in ("pid", "mid", "opp", "start"):       # a start time can move; ids can be linked later
            if r[f]:
                e[f] = r[f]
        snap.setdefault(id(e), (e, set()))[1].add(r["line"])
    for e, ls in snap.values():                        # several lines at once (alternate lines) stay together
        ls = sorted(ls)
        if not e["lines"] or e["lines"][-1][1] != ls:
            e["lines"].append([iso(now), ls])
    return n


def actual(m, pid, stat):
    """The player's number for this stat in a completed match, or None if we cannot tell."""
    side = "player1" if (m.get("player1") or {}).get("id") == pid else "player2" if (m.get("player2") or {}).get("id") == pid else None
    if not side:
        return None
    other = "player2" if side == "player1" else "player1"
    st = (m.get("stats") or {}).get(side) or {}
    direct = {"aces": "aces", "double_faults": "double_faults", "break_points_won": "break_points_converted"}
    if stat in direct:
        return st.get(direct[stat])
    sets = m.get("sets") or []
    try:
        g = [(int(s[side + "_games"]), int(s[other + "_games"])) for s in sets]
    except (KeyError, TypeError, ValueError):
        return None
    if not g:
        return None
    if stat == "sets_played":
        return len(g)
    if stat == "sets_won":
        return sum(a > b for a, b in g)
    if stat == "set_1_games_won":
        return g[0][0]
    if stat == "set_1_games_played":
        return sum(g[0])
    if any(s.get("is_super_tiebreak") for s in sets):
        return None                                    # apps differ on how a match tiebreak counts as games
    return {"games_won": sum(a for a, _ in g), "total_games": sum(a + b for a, b in g),
            "tiebreakers_played": sum({a, b} == {6, 7} for a, b in g)}.get(stat)


def pick_match(e, ms):
    if e["mid"]:
        hit = [m for m in ms if e["mid"] in (m.get("id"), m.get("canonical_id"), m.get("match_id"))]
        if hit:
            return hit[0]
    st = ts(e["start"])
    if not st:
        return None
    def opp(m):
        return [norm((m.get(s) or {}).get("name")) for s in ("player1", "player2") if (m.get(s) or {}).get("id") != e["pid"]]
    c = [m for m in ms if abs((datetime.date.fromisoformat(str(m.get("match_date"))[:10]) - st.date()).days) <= 1
         and (not e["opp"] or norm(e["opp"]) in opp(m))]
    return c[0] if len(c) == 1 else None               # two possible matches: leave it open rather than guess


def find_pid(get, name, cache):
    if name not in cache:
        its = (get("/tennis/players/search", {"q": norm(name)}).get("items")) or []
        hit = [p["id"] for p in its if norm(p.get("full_name") or p.get("name")) == norm(name)]
        cache[name] = hit[0] if len(hit) == 1 else ""
    return cache[name]


def settle(entries, get, now):
    due, ids, done = {}, {}, 0
    for e in entries:
        if e.get("result"):
            continue
        st = ts(e["start"]) or ts(e["first"])
        if now - st < datetime.timedelta(hours=SETTLE_AFTER_H):
            continue
        if now - st > datetime.timedelta(days=GIVE_UP_D):
            e["result"] = {"status": "not_found"}; done += 1
        else:
            due.setdefault(e["pid"] or norm(e["player"]), []).append((st, e))
    # newest first, so a few players with no result can never use up every lookup
    for who, es in sorted(due.items(), key=lambda kv: max(s for s, _ in kv[1]), reverse=True)[:MAX_PLAYERS]:
        try:
            pid = es[0][1]["pid"] or find_pid(get, es[0][1]["player"], ids)
            if not pid:
                continue
            frm = (min(s for s, _ in es) - datetime.timedelta(days=2)).date().isoformat()
            ms = [m for m in get("/tennis/players/%s/matches" % pid, {"limit": 50, "include": "stats", "date_from": frm}).get("items") or [] if not m.get("is_doubles")]
        except Exception as x:
            print("result lookup failed:", es[0][1]["player"], str(x)[:120]); continue
        for _, e in es:
            e["pid"] = pid
            m = pick_match(e, ms)
            how = str((m or {}).get("outcome") or "").upper()
            if not m or not how or how in ("SCHEDULED", "LIVE", "IN_PROGRESS"):
                continue
            base = {"mid": m.get("id"), "date": str(m.get("match_date"))[:10], "surface": m.get("surface"), "bo": m.get("best_of")}
            if how != "COMPLETED":
                e["result"] = dict(base, status=how.lower()); done += 1
                continue
            v = actual(m, pid, e["stat"])
            if v is not None:
                e["result"] = dict(base, status="final", act=v); done += 1
    return done


def load():
    return {f: json.load(open(f, encoding="utf-8")) for f in sorted(glob.glob(DIR + "/[0-9]*.json"))[-2:]}


def dump(path, obj):
    os.makedirs(DIR, exist_ok=True)
    with open(path + ".tmp", "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(path + ".tmp", path)


def main(get=None, now=None):
    get, now, failed = get or cito_api.get, now or datetime.datetime.now(UTC), []
    files = load()
    before = json.dumps(files, sort_keys=True)
    old = [e for f in files.values() for e in f]
    entries, props, bad = list(old), [], []
    for b in BOOKS:
        try:
            p, x = fetch_props(get, b)
            props += p; bad += x
            print("%s: %d props%s" % (b, len(p), ", %d unreadable" % len(x) if x else ""))
        except Exception as x:
            failed.append(b); print("%s: could not load props: %s" % (b, str(x)[:200]))
    new = add_lines(entries, props, now)
    done = settle(entries, get, now)
    if new:
        files.setdefault("%s/%s.json" % (DIR, now.strftime("%Y-%m")), []).extend(entries[len(old):])
    if json.dumps(files, sort_keys=True) != before:
        for f, es in files.items():
            dump(f, es)
    if bad:                                             # keep a few so the reader can be fixed
        dump(DIR + "/unreadable.json", bad[:10])
    print("new %d | settled %d | waiting %d | Cito calls %d" % (new, done, sum(not e.get("result") for e in entries), cito_api.STATS["calls"]))
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
