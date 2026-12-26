"""Tennis winner picks (admin Tennis tab only). Separate from CS2. Runs after tennis_lines.py in tennis-lines.yml.

Chance = logistic(0.7423*rating + 0.4038*surface rating + 4.0244*recent form); the ratings are Cito's pre-match Elo differences in
log-odds, form is how far a player beat expectations on serve and return points in the last 45 days.
Backtest (Oct 18 - Dec 21 2026, 3,170 tour + Challenger matches, refit weekly on earlier matches only): 68.0% right, higher-ranked
player 62.7%, opening betting favourite 68.5%. It does NOT beat the betting odds. Tournament level, fatigue and extra surface form
were tested and did not help, so they are shown as information only. ITF events and Grand Slams were not in the test; ITF gets no pick.
"""
import datetime, json, math, os, re, sys
import cito_api
from tennis_lines import UTC, iso, ts, dump

W = (0.7423, 0.4038, 4.0244)
LEVELS = {"G", "M", "A", "F", "D", "C", "PM", "P", "I"}
STORE, OUT = "tennis_data/picks.json", "tennis_picks.json"
AHEAD_H, REFRESH_H, MIN_RATED, MAX_CALLS = 36, 6, 20, 220
LN10 = math.log(10)


def logit(p):
    return math.log(p / (1 - p))


def chance(e1, e2, s1, s2, f1, f2):
    z = W[0] * (e1 - e2) / 400 * LN10 + W[1] * (s1 - s2) / 400 * LN10 + W[2] * (f1 - f2)
    return 1 / (1 + math.exp(-z))


def form(ms, pid, now):
    """Last 10 finished tour/Challenger matches from the 45 days before today: (form number, wins, losses)."""
    rows = []
    for m in ms:
        d = (now.date() - datetime.date.fromisoformat(str(m.get("match_date"))[:10])).days
        if m.get("is_doubles") or str(m.get("outcome")).upper() != "COMPLETED" or str(m.get("level")) not in LEVELS or not 1 <= d <= 45:
            continue
        side = "winner" if m.get("winner_id") == pid else "loser" if m.get("loser_id") == pid else None
        if not side:
            continue
        e, st, o = m.get("elo") or {}, m.get("stats") or {}, "loser" if side == "winner" else "winner"
        a, b, x = e.get(side + "_elo_pre"), e.get(o + "_elo_pre"), None
        me, op = st.get(side) or {}, st.get(o) or {}
        if a and b and me.get("serve_points") and op.get("serve_points") and me.get("service_points_won") is not None and op.get("service_points_won") is not None:
            x = me["service_points_won"] / me["serve_points"] - op["service_points_won"] / op["serve_points"] - .055 * (a - b) / 400 * LN10
        rows.append((str(m["match_date"])[:10] + str(m.get("scheduled_at") or ""), side == "winner", x))
    rows = sorted(rows)[-10:]
    v = [r[2] for r in rows if r[2] is not None]
    return (sum(v) / (len(v) + 4) if v else 0.0), sum(r[1] for r in rows), sum(not r[1] for r in rows)


def is_itf(m):
    return any(str(m.get(k) or "").startswith("itf_") for k in ("id", "match_id", "tournament_id")) or bool(re.match(r"[MW]\d{2,3}\b", str(m.get("tournament_name") or "")))


def ratings(p, surface):
    e = p.get("elo") or {}
    s = e.get(str(surface or "").lower())
    return (e.get("overall"), s or e.get("overall")) if e.get("overall") and (e.get("matches_rated") or 0) >= MIN_RATED else None


class Api:
    def __init__(self, get, now):
        self.get, self.now, self.calls, self.cache = get, now, 0, {}

    def matches(self, pid):
        if pid not in self.cache:
            if self.calls >= MAX_CALLS:
                raise RuntimeError("call limit for this run")
            self.calls += 1
            frm = (self.now - datetime.timedelta(days=48)).date().isoformat()
            self.cache[pid] = self.get("/tennis/players/%s/matches" % pid, {"limit": 60, "include": "stats,elo", "date_from": frm}).get("items") or []
        return self.cache[pid]


def event(get, events, tid):
    if tid and tid not in events:
        try:
            d = get("/tennis/tournaments/%s" % tid)
            d = d.get("tournament") or d.get("data") or d
            events[tid] = [str(d.get("level") or ""), d.get("tier") or d.get("edition_category") or ""]
        except Exception as x:
            print("event lookup failed:", tid, str(x)[:100]); return ["", ""]
    return events.get(tid, ["", ""])


def predict(m, api, events, itf=False):
    a, b, st = m.get("player1") or {}, m.get("player2") or {}, ts(m.get("scheduled_at"))
    if m.get("is_doubles") or not a.get("id") or not b.get("id") or not st or (is_itf(m) and not itf):
        return None
    if re.search(r"exhib|six kings|\butr\b|\blegends\b", str(m.get("tournament_name") or ""), re.I):
        return None
    ra, rb = ratings(a, m.get("surface")), ratings(b, m.get("surface"))
    if not ra or not rb:
        return None
    lv = event(api.get, events, m.get("tournament_id"))
    if lv[0] and lv[0] not in LEVELS and not itf:
        return None                                     # exhibitions, juniors, team events we never tested
    fa, fb = form(api.matches(a["id"]), a["id"], api.now), form(api.matches(b["id"]), b["id"], api.now)
    side = lambda p, r, f: {"id": p["id"], "name": p.get("name"), "ioc": p.get("ioc"), "rank": p.get("rank"), "elo": round(r[0]), "sel": round(r[1]), "f": round(f[0], 4), "w": f[1], "l": f[2]}
    return {"id": m.get("match_id") or m.get("id"), "start": iso(st), "tour": m.get("tour"), "event": m.get("tournament_name"), "level": lv[1],
            "surface": m.get("surface"), "round": m.get("round_name") or "", "p1": side(a, ra, fa), "p2": side(b, rb, fb), "p": round(chance(ra[0], rb[0], ra[1], rb[1], fa[0], fb[0]), 4), "at": iso(api.now)}


def settle(p, api):
    a, b, st = p["p1"]["id"], p["p2"]["id"], ts(p["start"])
    for m in api.matches(a):
        if {m.get("winner_id"), m.get("loser_id")} != {a, b} or abs((datetime.date.fromisoformat(str(m["match_date"])[:10]) - st.date()).days) > 2:
            continue
        how = str(m.get("outcome") or "").upper()
        if how == "COMPLETED":
            return {"status": "final", "won": 1 if m["winner_id"] == a else 2, "score": m.get("score_winner") or m.get("score") or ""}
        if how in ("RETIREMENT", "WALKOVER", "DEFAULT"):
            return {"status": how.lower()}
    return None


def record(picks):
    done = [p for p in picks if (p.get("result") or {}).get("status") == "final" and p["p"] != .5]
    ok = lambda p: (p["p"] > .5) == (p["result"]["won"] == 1)
    hi = [p for p in done if max(p["p"], 1 - p["p"]) >= .7]
    return {"w": sum(map(ok, done)), "l": sum(not ok(p) for p in done), "hw": sum(map(ok, hi)), "hl": sum(not ok(p) for p in hi)}


def main(get=None, now=None):
    get, now = get or cito_api.get, now or datetime.datetime.now(UTC)
    db = json.load(open(STORE, encoding="utf-8")) if os.path.exists(STORE) else {"picks": [], "events": {}}
    api, by, up, page = Api(get, now), {p["id"]: p for p in db["picks"]}, [], 1
    while page <= 6:
        b = get("/tennis/matches/upcoming", {"page_size": 100, "page": page, "include": "elo"})
        up += b.get("items") or []
        if not b.get("has_next"):
            break
        page += 1
    new = done = 0
    for m in up:
        st, old = ts(m.get("scheduled_at")), by.get(m.get("match_id") or m.get("id"))
        if not st or not now < st <= now + datetime.timedelta(hours=AHEAD_H):
            continue                                    # a pick is never made or changed after the start
        if old and not (st - now < datetime.timedelta(hours=REFRESH_H) and st - ts(old["at"]) >= datetime.timedelta(hours=REFRESH_H)):
            old["start"] = iso(st); continue
        try:
            p = predict(m, api, db["events"])
        except Exception as x:
            print("no pick:", m.get("name") or m.get("id"), str(x)[:100]); continue
        if p and old:
            old.update(p)
        elif p:
            db["picks"].append(p); by[p["id"]] = p; new += 1
    for p in db["picks"]:
        age = now - ts(p["start"])
        if p.get("result") or age < datetime.timedelta(hours=2):
            continue
        try:
            r = settle(p, api) or ({"status": "not_found"} if age > datetime.timedelta(days=5) else None)
        except Exception as x:
            print("result lookup failed:", str(x)[:100]); continue
        if r:
            p["result"] = r; done += 1
    dump(STORE, db)
    recent = sorted((p for p in db["picks"] if p.get("result")), key=lambda p: p["start"])[-20:]
    out = {"updated": iso(now), "itf": sum(is_itf(m) for m in up), "record": record(db["picks"]), "picks": sorted((p for p in db["picks"] if not p.get("result")), key=lambda p: p["start"]), "recent": recent[::-1]}
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    print("upcoming %d | new picks %d | settled %d | open %d | player lookups %d" % (len(up), new, done, len(out["picks"]), api.calls))
    return 0


if __name__ == "__main__":
    sys.exit(main())
