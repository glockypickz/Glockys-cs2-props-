"""Opponent adjustment by event tier (grader.OPP_ADJ_* / model.js oppAdjust) on the live grade, and the one-time regrade
of unstarted single Maps 1-2 locks (fetch_lines.needs_opp_adj). Hermetic: local files only (players.json in the repo),
no network calls. Needs node."""
import bisect, datetime, json, os, random, subprocess, sys, unittest

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
sys.path.insert(0, ROOT)
import grader
import fetch_lines as fl
from grader import (Grader, PROJ_SHRINK, MODEL_VERSION, OPP_ADJ_TAG, OPP_ADJ_W, OPP_ADJ_W_UNKNOWN, OPP_ADJ_MIN_MAPS,
                    event_tier, oa_day, round1, load_players, norm, tn)

_PL = None


def players():
    global _PL
    if _PL is None:
        _PL = load_players(os.path.join(ROOT, "players.json"))
    return _PL


def ref_factor(pl, name, team, opp, st, day):
    """Slow reference: recompute from scratch with only maps dated before `day`. Returns (maps, factor) like the grader."""
    rows = []
    for p in pl:
        if p.get("src") == "cito":
            continue
        logs = p.get("logs") or []
        pos = {(l.get("date"), l.get("n"), tn(l.get("opp"))) for l in logs if (l.get("mid") or 0) > 0}
        for l in logs:
            if l.get("mid") is not None and l["mid"] < 0 and (l.get("date"), l.get("n"), tn(l.get("opp"))) in pos:
                continue
            if l.get("kills") is None or not l.get("rd") or not l.get("date") or str(l["date"])[:10] >= day:
                continue
            rows.append((str(l["date"])[:10], (norm(p["name"]), tn(p.get("team"))), l))
    rows.sort(key=lambda r: r[0])
    cum, o, e, go, ge = {}, 0.0, 0.0, 0.0, 0.0
    hs = st == "hs"
    days = sorted({r[0] for r in rows})
    by = {}
    for r in rows:
        by.setdefault(r[0], []).append(r)
    for d in days:
        for _, pk, l in by[d]:
            c = cum.get(pk)
            if c and c[3] >= OPP_ADJ_MIN_MAPS:
                ob = (l.get("hs") or 0) if hs else l["kills"]
                ex = (c[1] if hs else c[0]) / c[2] * l["rd"]
                go += ob
                ge += ex
                if tn(l.get("opp")) == tn(opp):
                    o += ob
                    e += ex
        for _, pk, l in by[d]:
            c = cum.setdefault(pk, [0, 0, 0, 0])
            c[0] += l["kills"]; c[1] += l.get("hs") or 0; c[2] += l["rd"]; c[3] += 1
    k = norm(name)
    cands = [(k, tn(team))] + sorted(pk for pk in cum if pk[0] == k and pk != (k, tn(team)))
    maps = next((cum[pk][3] for pk in cands if pk in cum), None)
    pr = 75.0 if hs else 150.0
    f0 = (o + pr) / (e + pr) if e > 0 else 1.0
    g = go / ge if ge else 1.0
    return maps, f0 / g


JS = r"""
const M=require(process.argv[1]+'/model.js');const fs=require('fs');
const d=M.decodePlayers(JSON.parse(fs.readFileSync(process.argv[1]+'/players.json','utf8')));const q=JSON.parse(fs.readFileSync(0,'utf8'));
const ctx=M.build(d.players,null,null,d.ranks||{});
const adj=q.adj.map(c=>M.oppAdjust(ctx,c.name,c.team,c.opp,c.st,c.start,c.period,c.tier));
const gr=q.grade.map(c=>{const p=d.players[c.i];const g=M.grade(ctx,p,c.st,c.line,c.opp,{team:c.team,before:c.before,period:c.period,start:c.start,name:c.name,tier:c.tier,ev:null,maps:[],teamStr:0});
 return g?{proj:g.proj,projRaw:g.projRaw,grade:g.grade,pick:g.pick,mult:g.oppAdj?g.oppAdj.mult:null,unadj:g.v1.projUnadj==null?g.v1.proj:g.v1.projUnadj,raw:g.v1.proj}:null});
const tiers=q.tiers.map(c=>M.matchTier(c.team,c.opp,c.start,c.games));
process.stdout.write(JSON.stringify({K:{tag:M.OPP_ADJ_TAG,w:M.OPP_ADJ_W,wu:M.OPP_ADJ_W_UNKNOWN,prior:M.OPP_ADJ_PRIOR,min:M.OPP_ADJ_MIN_MAPS,version:M.VERSION,shrink:M.PROJ_SHRINK},
 et:[1,2,3,4,5,0,null,'x'].map(M.eventTier),day:q.days.map(M.oaDay),adj:adj,grade:gr,tiers:tiers}));
"""


def js(q):
    r = subprocess.run(["node", "-e", JS, ROOT], input=json.dumps(q), capture_output=True, text=True, check=True)
    return json.loads(r.stdout)


GAMES = [{"team1": "Team Spirit", "team2": "FaZe Clan", "start": "2026-12-06T18:00:00.000+00:00", "tier": 1},
         {"team1": "NAVI", "team2": "MOUZ", "start": "2026-12-06T18:00:00Z", "tier": 2},
         {"team1": "NAVI", "team2": "MOUZ", "start": "2026-12-09T18:00:00Z", "tier": 3},
         {"team1": "Vitality", "team2": "G2", "start": "2026-12-06T18:00:00Z"},
         {"team1": "1w Team", "team2": "Vitality", "start": "2026-12-11T09:00:00.000+00:00", "tier": 1}]


class Constants(unittest.TestCase):
    def test_values_and_parity(self):
        self.assertEqual(OPP_ADJ_W, {"T1": 1.0, "T2": 1.5, "T3": 1.5})
        self.assertEqual(OPP_ADJ_W_UNKNOWN, 0.0)
        self.assertEqual(OPP_ADJ_MIN_MAPS, 10)
        self.assertEqual(MODEL_VERSION, "v1f")            # not a model version bump
        self.assertTrue(str(fl.REGRADE_TAG).startswith(("shrink-", "tune-")))      # not a regrade-tag bump
        self.assertTrue(0.90 <= PROJ_SHRINK <= 1.00)   # set by tune_daily.py within its range
        j = js({"adj": [], "grade": [], "tiers": [], "days": []})
        self.assertEqual(j["K"], {"tag": OPP_ADJ_TAG, "w": OPP_ADJ_W, "wu": OPP_ADJ_W_UNKNOWN, "prior": grader.OPP_ADJ_PRIOR,
                                  "min": OPP_ADJ_MIN_MAPS, "version": MODEL_VERSION, "shrink": PROJ_SHRINK})

    def test_event_tier_and_day(self):
        # games.json "tier" is the site tier (update_games.site_tier): 1 = T1, 2 = T2, 3 = T3
        self.assertEqual([event_tier(x) for x in (1, 2, 3, 4, 5, 0, None, "x")], ["T1", "T2", "T3", None, None, None, None, None])
        from update_games import site_tier
        self.assertEqual([event_tier(site_tier(x)) for x in (1, 2, 3, 4, 5, 0, None, "x")], ["T1", "T1", "T2", "T3", None, None, None, None])
        days = ["2026-12-06T05:59:00Z", "2026-12-06T06:00:00Z", "2026-12-06T18:00:00.000+00:00", "2026-12-06", ""]
        self.assertEqual([oa_day(x) for x in days], ["2026-12-05", "2026-12-06", "2026-12-06", "2026-12-06", None])
        j = js({"adj": [], "grade": [], "tiers": [], "days": days})
        self.assertEqual(j["et"], ["T1", "T2", "T3", None, None, None, None, None])
        self.assertEqual(j["day"], [oa_day(x) for x in days])

    def test_match_tier(self):
        G = Grader([], {})
        cases = [("Spirit", "FaZe", "2026-12-06T20:00:00Z", "T1"), ("FaZe", "Spirit", "2026-12-07T10:00:00Z", "T1"),
                 ("Spirit", "FaZe", "2026-12-08T10:00:00Z", None),     # more than 30 h away
                 ("MOUZ", "NAVI", "2026-12-06T17:00:00Z", "T2"), ("NAVI", "MOUZ", "2026-12-09T12:00:00Z", "T3"),
                 ("Vitality", "G2", "2026-12-06T18:00:00Z", None),     # no tier in games.json
                 ("Spirit", "MOUZ", "2026-12-06T18:00:00Z", None),       # other pairs, one team each: not the same match
                 ("1winners", "Team Vitality", "2026-12-11T09:00:00Z", "T1"),  # one side renamed: one team + start within 3 h
                 ("Team Vitality", "1winners", "2026-12-11T13:00:00Z", None),  # one team only and 4 h away: unknown
                 ("Team Vitality", "1win", "2026-12-11T13:00:00Z", "T1")]  # book "1win" = bo3.gg "1w Team" (TEAM_ALIASES): same pair
        for team, opp, start, want in cases:
            self.assertEqual(G.match_tier(team, opp, start, games=GAMES), want, (team, opp, start))
        j = js({"adj": [], "grade": [], "days": [], "tiers": [{"team": a, "opp": b, "start": s, "games": GAMES} for a, b, s, _ in cases]})
        self.assertEqual(j["tiers"], [w for *_, w in cases])


def sample_props(n=60, seed=5):
    try:
        hist = json.load(open(os.path.join(ROOT, "lines_history.json"), encoding="utf-8"))["entries"]
    except Exception:
        hist = []
    rnd = random.Random(seed)
    out = [e for e in hist if "+" not in e["player"] and e.get("opponent") and e.get("start")]
    rnd.shuffle(out)
    return out[:n]


class Factor(unittest.TestCase):
    def test_factor_matches_slow_reference_and_uses_only_earlier_maps(self):
        pl = players()["players"]
        G = Grader(pl, {})
        n = 0
        for e in sample_props(25):
            st = "hs" if "head" in e["stat"].lower() else "kills"
            day = oa_day(e["start"])
            maps, f = ref_factor(pl, e["player"], e.get("team"), e["opponent"], st, day)
            self.assertEqual(G.oa_player_maps(e["player"], e.get("team"), day), maps)
            self.assertAlmostEqual(G.opp_factor(e["opponent"], st, day), f, places=9)
            n += 1
        self.assertGreater(n, 10)

    def test_no_look_ahead(self):
        # extra maps on or after the match day do not change the factor or the player's map count
        pl = players()["players"]
        e = sample_props(1, seed=11)[0]
        day = oa_day(e["start"])
        G0 = Grader(pl, {})
        f0 = G0.opp_factor(e["opponent"], "kills", day)
        m0 = G0.oa_player_maps(e["player"], e.get("team"), day)
        extra = [{"name": "zz_late_%d" % i, "team": "zz", "logs": [{"date": day, "mid": 999000 + j, "n": 1, "kills": 60, "hs": 30, "rd": 20,
                                                                  "opp": e["opponent"]} for j in range(15)]} for i in range(3)]
        G1 = Grader(pl + extra, {})
        self.assertEqual(G1.opp_factor(e["opponent"], "kills", day), f0)
        self.assertEqual(G1.oa_player_maps(e["player"], e.get("team"), day), m0)
        # the day after, those maps count (they are before the day now; the late players have < 10 maps so they add nothing)
        self.assertEqual(G1.oa_player_maps("zz_late_0", "zz", "9999-12-31"), 15)


class GradePath(unittest.TestCase):
    def test_grade_applies_mult_singles_maps12_only_and_js_parity(self):
        pl = players()["players"]
        G = Grader(pl, players().get("ranks") or {})
        idx = {id(p): i for i, p in enumerate(pl)}
        adj_q, gr_q, py_adj, py_gr = [], [], [], []
        used = 0
        for e in sample_props(60, seed=3):
            p = G.find(e["player"], e.get("team"))
            if not p:
                continue
            st = "hs" if "head" in e["stat"].lower() else "kills"
            for tier in ("T1", "T2", "T3", None):
                for period in ("Maps 1-2", "Map 1"):
                    oa = G.opp_adjust(e["player"], e.get("team"), e["opponent"], st, e["start"], period=period, tier=tier)
                    if period == "Map 1" or tier is None:
                        self.assertEqual(oa["mult"], 1.0)
                    adj_q.append({"name": e["player"], "team": e.get("team"), "opp": e["opponent"], "st": st, "start": e["start"],
                                  "period": period, "tier": tier})
                    py_adj.append(oa)
            before = e["start"][:10]
            base = G.grade(p, st, float(e["line"]), e["opponent"], e.get("team"), before=before, ev=None, maps=[], team_str=0.0)
            if not base:
                continue
            g = G.grade(p, st, float(e["line"]), e["opponent"], e.get("team"), before=before, ev=None, maps=[], team_str=0.0,
                        start=e["start"], name=e["player"], tier="T2")
            mult = g["opp_adj"]["mult"]
            used += mult != 1.0
            self.assertEqual(g["proj_raw"], round1(base["v1"]["proj"] * mult))
            self.assertEqual(g["proj"], round1(base["v1"]["proj"] * mult * PROJ_SHRINK))
            no = G.grade(p, st, float(e["line"]), e["opponent"], e.get("team"), before=before, ev=None, maps=[], team_str=0.0,
                         start=e["start"], name=e["player"], tier="T2", opp_adj=False)
            self.assertEqual((no["proj"], no["grade"], no["pick"]), (base["proj"], base["grade"], base["pick"]))
            gr_q.append({"i": idx[id(p)], "st": st, "line": float(e["line"]), "opp": e["opponent"], "team": e.get("team"),
                         "before": before, "period": "Maps 1-2", "start": e["start"], "name": e["player"], "tier": "T2"})
            py_gr.append(g)
        self.assertGreater(used, 10)
        j = js({"adj": adj_q, "grade": gr_q, "tiers": [], "days": []})
        for a, b in zip(py_adj, j["adj"]):
            self.assertEqual((a["w"], a["tier"], a["tag"]), (b["w"], b["tier"], b["tag"]))
            self.assertAlmostEqual(a["mult"], b["mult"], places=9)
            self.assertEqual(a["f"] is None, b["f"] is None)
        same = 0
        for a, b in zip(py_gr, j["grade"]):
            self.assertAlmostEqual(a["opp_adj"]["mult"], b["mult"], places=9)
            self.assertAlmostEqual(b["raw"], b["unadj"] * b["mult"], places=9)     # JS applies the same multiplier
            self.assertEqual(b["proj"], round1(b["raw"] * PROJ_SHRINK))
            ua = a["v1"].get("proj_unadj", a["v1"]["proj"])
            if abs(ua - b["unadj"]) < 1e-9:   # same unadjusted projection (JS/Python base gaps are checked by parity_check.py)
                same += 1
                self.assertEqual((a["proj"], a["grade"], a["pick"]), (b["proj"], b["grade"], b["pick"]))
        self.assertGreater(same, 10)

    def test_no_start_or_unknown_tier_is_unchanged(self):
        pl = players()["players"]
        G = Grader(pl, {})
        for e in sample_props(15, seed=8):
            p = G.find(e["player"], e.get("team"))
            if not p:
                continue
            st = "hs" if "head" in e["stat"].lower() else "kills"
            before = e["start"][:10]
            base = G.grade(p, st, float(e["line"]), e["opponent"], e.get("team"), before=before, ev=None, maps=[], team_str=0.0)
            for kw in ({}, {"start": e["start"], "tier": None}, {"start": e["start"], "tier": "T9"}):
                g = G.grade(p, st, float(e["line"]), e["opponent"], e.get("team"), before=before, ev=None, maps=[], team_str=0.0, **kw)
                if base:
                    self.assertEqual((g["proj"], g["grade"], g["pick"]), (base["proj"], base["grade"], base["pick"]))


# ---- lock / regrade path ----
class _FakeGrader:
    """Grader stand-in: projection 30.0; the opponent adjustment multiplies it by `mult` for single Maps 1-2 props."""
    def __init__(self, mult=1.1, tier="T2"):
        self.tier = tier
        self.real = Grader([], {})
        self.calls = []
        self.mult = mult

    def match_ev(self, *a):
        return None, None

    def confirmed_maps(self, *a):
        return None

    def find(self, name, team=None):
        return {"name": name}

    def grade(self, p, st, line, opp, team=None, book=None, odds=None, before="9999", period=None, ev=None, maps=None, shrink=None,
              start=None, name=None, tier="auto", opp_adj=True):
        self.calls.append((name, start))
        m = 1.0 if grader.is_map1(period) or self.tier is None else self.mult
        r = self.real._v1_result(30.0 * m, line, st, book, odds, period=period, shrink=PROJ_SHRINK)
        r["v1"] = {"proj": 30.0 * m, "proj_unadj": 30.0}
        r["opp_adj"] = {"mult": m, "f": None if m == 1.0 else 1.0 + (m - 1) / 1.5, "w": 0.0 if self.tier is None else 1.5,
                        "tier": self.tier, "tag": OPP_ADJ_TAG}
        return r

    tier = None

    def match_tier(self, *a, **k):
        return self.tier

    def grade_combo(self, *a, **k):
        self.calls.append(("combo", None))
        return self.real._v1_result(60.0, a[3], a[2], None, None, shrink=PROJ_SHRINK)


T0 = datetime.datetime(2026, 12, 9, 18, 0, tzinfo=datetime.timezone.utc)
NOW = datetime.datetime(2026, 12, 8, 20, 0, tzinfo=datetime.timezone.utc)
OLD = {"grade": "B", "pick": "UNDER", "line": 28.5, "proj": 27.0, "proj_raw": 30.0, "shrink": 0.9, "model": "v1f", "rg": __import__("fetch_lines").REGRADE_TAG,
       "at": "2026-12-08T10:00:00+00:00", "mo": {"p": 0.6}}


def entry(lock=None, player="donk", period="Maps 1-2", result=None, line=28.5):
    e = {"book": "PrizePicks", "player": player, "team": "Spirit", "opponent": "FaZe", "stat": "Kills",
         "period": period, "line": line, "odds": None, "start": "2026-12-09T18:00:00Z"}
    if lock is not None:
        e["lock"] = lock
    if result is not None:
        e["result"] = result
    return e


class Regrade(unittest.TestCase):
    def test_unstarted_single_regraded_once(self):
        g, e = _FakeGrader(), entry(lock=dict(OLD))
        self.assertTrue(fl.needs_regrade(e))
        fl.try_lock(g, e, NOW, T0)
        lk = e["lock"]
        self.assertEqual(g.calls, [("donk", "2026-12-09T18:00:00Z")])
        self.assertEqual((lk["oa"], lk["oa_t"], lk["oa_w"], lk["rg"], lk["model"]), (OPP_ADJ_TAG, "T2", 1.5, __import__("fetch_lines").REGRADE_TAG, "v1f"))
        self.assertEqual((lk["proj_raw"], lk["proj"], lk["proj_unadj"]), (33.0, round1(33.0 * PROJ_SHRINK), 30.0))
        self.assertEqual(lk["mo"], OLD["mo"])
        fl.try_lock(g, e, NOW, T0)          # once only
        self.assertEqual(len(g.calls), 1)
        self.assertFalse(fl.needs_regrade(e))

    def test_started_and_settled_never_touched(self):
        for now in (T0, T0 + datetime.timedelta(minutes=1), T0 + datetime.timedelta(days=3)):
            g, e = _FakeGrader(), entry(lock=dict(OLD))
            fl.try_lock(g, e, now, T0)
            self.assertEqual((g.calls, e["lock"]), ([], OLD))
        g, e = _FakeGrader(), entry(lock=dict(OLD), result={"act": 25, "outcome": "hit"})
        self.assertFalse(fl.needs_regrade(e))
        self.assertFalse(fl.needs_opp_adj(e))
        fl.try_lock(g, e, NOW, T0)
        self.assertEqual((g.calls, e["lock"]), ([], OLD))

    def test_combo_and_map1_locks_not_regraded(self):
        for e in (entry(lock=dict(OLD), player="donk + sh1ro", line=50.5), entry(lock=dict(OLD), period="Map 1")):
            g = _FakeGrader()
            self.assertFalse(fl.needs_opp_adj(e))
            self.assertFalse(fl.needs_regrade(e))
            fl.try_lock(g, e, NOW, T0)
            self.assertEqual(g.calls, [])
            self.assertEqual(e["lock"], OLD)

    def test_unknown_tier_then_tier_appears_regraded_once_more(self):
        g, e = _FakeGrader(tier=None), entry(lock=dict(OLD))
        fl.try_lock(g, e, NOW, T0)                       # regraded with no tier: no adjustment, tag set, oa_t None
        self.assertEqual((e["lock"]["oa"], e["lock"]["oa_t"], e["lock"]["proj_raw"]), (OPP_ADJ_TAG, None, 30.0))
        fl.try_lock(g, e, NOW, T0)                       # still no tier: left alone
        self.assertEqual(len(g.calls), 1)
        g.tier = "T2"                                    # games.json now has the tier
        self.assertTrue(fl.oa_tier_appeared(g, e))
        fl.try_lock(g, e, NOW, T0)
        self.assertEqual((len(g.calls), e["lock"]["oa_t"], e["lock"]["proj_raw"], e["lock"]["rg"]), (2, "T2", 33.0, __import__("fetch_lines").REGRADE_TAG))
        fl.try_lock(g, e, NOW, T0)                       # once only
        self.assertEqual(len(g.calls), 2)
        started = entry(lock=dict(e["lock"]))
        started["lock"]["oa_t"] = None
        fl.try_lock(g, started, T0, T0)                  # started: never
        self.assertEqual(len(g.calls), 2)
        settled = entry(lock=dict(started["lock"]), result={"act": 20})
        self.assertFalse(fl.oa_tier_appeared(g, settled))

    def test_new_locks_carry_tag(self):
        for e in (entry(), entry(player="donk + sh1ro", line=50.5), entry(period="Map 1")):
            fl.try_lock(_FakeGrader(), e, NOW, T0)
            self.assertEqual(e["lock"]["oa"], OPP_ADJ_TAG)
            self.assertFalse(fl.needs_opp_adj(e))


if __name__ == "__main__":
    unittest.main()
