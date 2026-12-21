"""Uniform projection shrink (grader.PROJ_SHRINK / model.js PROJ_SHRINK) on the live grade.
Hermetic: local files only (players.json in the repo), no Cito / KashRock calls. Needs node."""
import json, os, random, re, subprocess, sys, unittest, datetime

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
sys.path.insert(0, ROOT)
import grader
import fetch_lines as fl
from grader import Grader, PROJ_SHRINK, MODEL_VERSION, round1, load_players

JS = r"""
const M=require(process.argv[1]+'/model.js');const cases=JSON.parse(require('fs').readFileSync(0,'utf8'));
const ctx={P:M.PARAMS};
const out=cases.map(c=>{const r=M.v1Result(ctx,c.mu,c.line,c.st,c.book,c.odds,[],c.period,c.n,c.k);
 return r?{proj:r.proj,proj_raw:r.projRaw,shrink:r.shrink,pick:r.pick,grade:r.grade,stake:r.stake,p_over:r.pOver,p_pick:r.pPick,edge_pp:r.edgePP}:null});
process.stdout.write(JSON.stringify({K:M.PROJ_SHRINK,version:M.VERSION,out:out}));
"""


def js(cases):
    r = subprocess.run(["node", "-e", JS, ROOT], input=json.dumps(cases), capture_output=True, text=True, check=True)
    return json.loads(r.stdout)


class ShrinkConstant(unittest.TestCase):
    def test_value_and_parity(self):
        self.assertTrue(0.90 <= PROJ_SHRINK <= 1.00)   # set by tune_daily.py within its range
        j = js([])
        self.assertEqual(j["K"], PROJ_SHRINK)          # model.js and grader.py agree
        self.assertEqual(j["version"], MODEL_VERSION)
        self.assertEqual(MODEL_VERSION, "v1f")          # the shrink is not a model bump
        self.assertTrue(str(fl.REGRADE_TAG).startswith(("shrink-", "tune-")))    # bumped once so unstarted locks are regraded with the shrink

    def test_in_range(self):
        self.assertTrue(0.5 < PROJ_SHRINK <= 1.0)


class V1ResultParity(unittest.TestCase):
    def cases(self):
        rnd = random.Random(7)
        out = []
        for _ in range(1500):
            st = rnd.choice(["kills", "hs"])
            line = rnd.choice([x / 2 for x in range(17, 101)]) if st == "kills" else rnd.choice([x / 2 for x in range(9, 61)])
            mu = line * rnd.uniform(0.7, 1.35)
            out.append({"mu": mu, "line": line, "st": st, "book": rnd.choice(["PrizePicks", "Underdog", None]),
                        "odds": rnd.choice([None, -137, -119, 100, 110, -150]), "period": rnd.choice(["Maps 1-2", "Map 1"]),
                        "n": rnd.choice([1, 1, 1, 2, 3]), "k": rnd.choice([1.0, PROJ_SHRINK, 0.93, 0.85])})
        return out

    def test_python_js_agree(self):
        cs = self.cases()
        G = Grader([], {})
        jo = js(cs)["out"]
        bad = 0
        for c, j in zip(cs, jo):
            p = G._v1_result(c["mu"], c["line"], c["st"], c["book"], c["odds"], period=c["period"], n_players=c["n"], shrink=c["k"])
            if (p is None) != (j is None):
                bad += 1; continue
            if p is None:
                continue
            ok = (p["proj"] == j["proj"] and p["proj_raw"] == j["proj_raw"] and p["pick"] == j["pick"] and p["grade"] == j["grade"]
                  and p["stake"] == j["stake"] and abs(p["p_over"] - j["p_over"]) < 1e-4 and abs(p["edge_pp"] - j["edge_pp"]) < 0.01
                  and p["shrink"] == j["shrink"] == c["k"])
            bad += not ok
        self.assertEqual(bad, 0)

    def test_shrink_feeds_pick_and_letter(self):
        G = Grader([], {})
        for c in self.cases()[:400]:
            a = G._v1_result(c["mu"], c["line"], c["st"], c["book"], c["odds"], period=c["period"], n_players=c["n"], shrink=PROJ_SHRINK)
            b = G._v1_result(c["mu"] * PROJ_SHRINK, c["line"], c["st"], c["book"], c["odds"], period=c["period"], n_players=c["n"])
            self.assertEqual((a["proj"], a["pick"], a["grade"], a["edge_pp"]), (b["proj"], b["pick"], b["grade"], b["edge_pp"]))
            self.assertEqual(a["edge"], round(a["proj"] - c["line"], 1))   # shown edge = shrunk proj - line
            self.assertEqual(a["proj_raw"], round1(c["mu"]))

    def test_default_off_for_direct_callers(self):
        # Scout / shadow / backtest scripts call _v1_result directly: unchanged (shrink 1.0)
        G = Grader([], {})
        r = G._v1_result(30.0, 27.5, "kills", "PrizePicks", None)
        self.assertEqual((r["proj"], r["shrink"]), (30.0, 1.0))


class LiveGrade(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        d = load_players(os.path.join(ROOT, "players.json"))
        cls.G = Grader(d["players"], d.get("ranks") or {})
        cls.ps = [p for p in d["players"] if len(p.get("logs") or []) >= 10][:15]

    def test_grade_uses_shrink(self):
        n = 0
        for p in self.ps:
            r = self.G.grade(p, "kills", 30.5, "", before="9999")
            r1 = self.G.grade(p, "kills", 30.5, "", before="9999", shrink=1.0)
            if not r:
                continue
            n += 1
            k = PROJ_SHRINK * grader.KILLS_LOW_LIFT   # a 30.5 kill line is under HIGH_LINE_AT
            self.assertAlmostEqual(r["shrink"], k, places=9)
            self.assertEqual(r["proj_raw"], r1["proj"])
            self.assertAlmostEqual(r["proj"], r1["proj"] * k, delta=0.11)
            self.assertEqual(r1["shrink"], 1.0)
        self.assertGreater(n, 5)


class _FakeGrader:
    """Records the shrink each (re)lock used; projection 30.0 before shrink."""
    def __init__(self):
        self.real = Grader([], {})
        self.calls = []

    def match_ev(self, *a):
        return None, None

    def confirmed_maps(self, *a):
        return None

    def find(self, name, team=None):
        return {"name": name}

    def grade(self, p, st, line, opp, team=None, book=None, odds=None, before="9999", period=None, ev=None, maps=None, shrink=None, **kw):
        k = PROJ_SHRINK if shrink is None else shrink
        self.calls.append(k)
        return self.real._v1_result(30.0, line, st, book, odds, period=period, shrink=k)

    grade_combo = None


def entry(lock=None, start="2026-12-06T18:00:00Z", result=None):
    e = {"book": "PrizePicks", "player": "donk", "team": "Spirit", "opponent": "FaZe", "stat": "Kills",
         "period": "Maps 1-2", "line": 28.5, "odds": None, "start": start}
    if lock is not None:
        e["lock"] = lock
    if result is not None:
        e["result"] = result
    return e


NOW = datetime.datetime(2026, 12, 5, 12, 0, tzinfo=datetime.timezone.utc)
T0 = datetime.datetime(2026, 12, 6, 18, 0, tzinfo=datetime.timezone.utc)
OLD = {"grade": "B", "pick": "OVER", "line": 28.5, "proj": 30.0, "model": "v1f", "rg": "h2h-2",
       "at": "2026-12-04T10:00:00+00:00", "mo": {"p": 0.6}}


class LockPath(unittest.TestCase):
    def test_new_lock_records_shrink(self):
        g, e = _FakeGrader(), entry()
        fl.try_lock(g, e, NOW, T0)
        self.assertEqual(e["lock"]["shrink"], PROJ_SHRINK)
        self.assertEqual(e["lock"]["proj_raw"], 30.0)
        self.assertEqual(e["lock"]["proj"], round1(30.0 * PROJ_SHRINK))
        self.assertEqual(e["lock"]["pick"], "OVER" if round1(30.0 * PROJ_SHRINK) >= 28.5 else "UNDER")   # the shrunk projection decides the pick
        self.assertEqual(e["lock"]["model"], "v1f")

    def test_unstarted_h2h2_lock_regraded_once_with_shrink(self):
        g, e = _FakeGrader(), entry(lock=dict(OLD))
        self.assertTrue(fl.needs_regrade(e))
        fl.try_lock(g, e, NOW, T0)
        self.assertEqual(g.calls, [PROJ_SHRINK])
        lk = e["lock"]
        self.assertEqual((lk["proj"], lk["proj_raw"], lk["pick"], lk["shrink"], lk["rg"], lk["model"]),
                         (round1(30.0 * PROJ_SHRINK), 30.0, "OVER" if round1(30.0 * PROJ_SHRINK) >= 28.5 else "UNDER", PROJ_SHRINK,
                          __import__("fetch_lines").REGRADE_TAG, "v1f"))
        self.assertEqual(lk["mo"], OLD["mo"])            # match odds carried over
        fl.try_lock(g, e, NOW, T0)                       # once only
        self.assertEqual(g.calls, [PROJ_SHRINK])

    def test_unstarted_lock_without_rg_regraded(self):
        lk = dict(OLD); lk.pop("rg")
        g, e = _FakeGrader(), entry(lock=lk)
        fl.try_lock(g, e, NOW, T0)
        self.assertEqual((g.calls, e["lock"]["rg"], e["lock"]["shrink"]), ([PROJ_SHRINK], __import__("fetch_lines").REGRADE_TAG, PROJ_SHRINK))

    def test_started_lock_never_touched(self):
        for now in (T0, T0 + datetime.timedelta(minutes=5), T0 + datetime.timedelta(days=2)):
            g, e = _FakeGrader(), entry(lock=dict(OLD))
            fl.try_lock(g, e, now, T0)
            self.assertEqual(g.calls, [])
            self.assertEqual(e["lock"], OLD)

    def test_settled_lock_never_touched(self):
        g = _FakeGrader()
        e = entry(lock=dict(OLD), result={"act": 25, "outcome": "loss"})
        r0 = dict(e["result"])
        self.assertFalse(fl.needs_regrade(e))
        fl.try_lock(g, e, NOW, T0)                        # even before the listed start (moved / early settle)
        self.assertEqual(g.calls, [])
        self.assertEqual((e["lock"], e["result"]), (OLD, r0))

    def test_started_lock_untouched_in_history_run(self):
        # full update_history pass over a saved history: started / settled entries come out byte-identical
        import tempfile, shutil, copy
        td = tempfile.mkdtemp(); self.addCleanup(shutil.rmtree, td)
        started = entry(lock=dict(OLD), start="2026-12-05T10:00:00Z")
        settled = entry(lock=dict(OLD), start="2026-12-04T10:00:00Z", result={"act": 31, "outcome": "win"})
        settled["player"] = "m0NESY"
        upcoming = entry(lock=dict(OLD), start="2026-12-06T18:00:00Z"); upcoming["player"] = "ZywOo"
        hist = {"updated": "x", "entries": [started, settled, upcoming]}
        path = os.path.join(td, "lines_history.json")
        json.dump(hist, open(path, "w"))
        before = copy.deepcopy(hist["entries"])
        board = [{"player": e["player"], "team": e["team"], "opponent": e["opponent"], "stat": e["stat"], "period": e["period"],
                  "line": 28.5, "odds": None, "starts_at": e["start"], "book": e["book"]} for e in (started, settled, upcoming)]
        g = _FakeGrader()
        import types
        stubs = {"cito_odds": types.SimpleNamespace(refresh=lambda now: None),      # hermetic: no Cito call
                 "shadow": types.SimpleNamespace(apply=lambda *a, **k: None),
                 "settle": types.SimpleNamespace(settle_all=lambda *a, **k: None)}
        saved = {k: sys.modules.get(k) for k in stubs}
        sys.modules.update(stubs)
        def restore():
            for k, v in saved.items():
                if v is None: sys.modules.pop(k, None)
                else: sys.modules[k] = v
        self.addCleanup(restore)
        for attr, val in (("HISTORY_FILE", path), ("PREGAME_FILE", os.path.join(td, "pregame.json")), ("MOVES_FILE", os.path.join(td, "line_moves.json")), ("OPP_LINES_FILE", os.path.join(td, "opp_lines.json")), ("load_grader", lambda: g)):
            self.addCleanup(setattr, fl, attr, getattr(fl, attr)); setattr(fl, attr, val)
        fl.update_history(board, NOW.isoformat(timespec="seconds"))
        out = {e["player"]: e for e in json.load(open(path))["entries"]}
        self.assertEqual(out["donk"]["lock"], before[0]["lock"])
        self.assertEqual((out["m0NESY"]["lock"], out["m0NESY"]["result"]), (before[1]["lock"], before[1]["result"]))
        self.assertEqual((out["ZywOo"]["lock"]["rg"], out["ZywOo"]["lock"]["shrink"]), (__import__("fetch_lines").REGRADE_TAG, PROJ_SHRINK))


if __name__ == "__main__":
    unittest.main()


class Map1Shrink(unittest.TestCase):
    def test_map1_shrink_parity_and_applied(self):
        import re, grader
        js = open(os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "model.js"), encoding="utf-8").read()
        self.assertEqual(float(re.search(r"var MAP1_SHRINK=([0-9.]+)", js).group(1)), grader.MAP1_SHRINK)
        self.assertLess(grader.MAP1_SHRINK, 1.0)


class MinSeries(unittest.TestCase):
    """Fewer than MIN_SERIES earlier series = no grade, in grader.py and model.js alike."""
    def test_js_matches_python(self):
        js = open(os.path.join(ROOT, "model.js"), encoding="utf-8").read()
        self.assertEqual(int(re.search(r"var MIN_SERIES=([0-9]+)", js).group(1)), grader.MIN_SERIES)
        self.assertEqual(grader.MIN_SERIES, 3)

    def test_thin_history_gets_no_grade(self):
        def log(mid, d, n, k):
            return {"date": d, "mid": mid, "n": n, "map": "Mirage", "opp": "Opp", "kills": k, "hs": k // 2, "rd": 24, "rw": 13}
        logs = []
        for i, d in enumerate(["2026-11-01", "2026-11-05", "2026-11-09", "2026-11-13"]):
            logs += [log(100 + i, d, 1, 15), log(100 + i, d, 2, 16)]
        p = {"name": "thin", "team": "Team A", "logs": logs}
        g = grader.Grader([p], {})
        self.assertIsNone(g.grade(p, "kills", 30.5, "Opp", "Team A", before="2026-11-06"))   # 2 earlier series
        self.assertIsNotNone(g.grade(p, "kills", 30.5, "Opp", "Team A", before="2026-11-10"))  # 3 earlier series




class HighLine(unittest.TestCase):
    """Extra cuts on high lines, the same in grader.py and model.js."""
    def test_js_matches_python(self):
        js = open(os.path.join(ROOT, "model.js"), encoding="utf-8").read()
        for k in ("HIGH_LINE_AT", "HIGH_LINE_SHRINK", "KILLS_LOW_LIFT", "HS_HIGH_AT", "HS_HIGH_PCT", "HS_HIGH_SHRINK", "HS_PCT_DAYS", "HS_PCT_MIN_KILLS"):
            self.assertEqual(float(re.search(k + r"=([0-9.]+)", js).group(1)), float(getattr(grader, k)), k)

    @staticmethod
    def player(kills, hs, n=10):
        logs = []
        for i in range(n):
            d = "2026-11-%02d" % (i + 1)
            logs += [{"date": d, "mid": 300 + i, "n": 1, "map": "Mirage", "opp": "Opp", "kills": kills, "hs": hs, "rd": 24, "rw": 13},
                     {"date": d, "mid": 300 + i, "n": 2, "map": "Nuke", "opp": "Opp", "kills": kills, "hs": hs, "rd": 24, "rw": 13}]
        return {"name": "x", "team": "Team A", "logs": logs}

    def test_kills(self):
        m = grader.high_line_mult
        self.assertEqual(m("kills", "Maps 1-2", 31.5), grader.HIGH_LINE_SHRINK)
        self.assertEqual(m("kills", None, 32.5), grader.HIGH_LINE_SHRINK)
        self.assertEqual(m("kills", "Maps 1-2", 30.5), grader.KILLS_LOW_LIFT)
        self.assertEqual(m("kills", "Map 1", 31.5), 1.0)

    def test_headshots_depend_on_hs_share(self):
        m = grader.high_line_mult
        low, high = self.player(16, 8), self.player(16, 11)   # 50% and 69% headshots, 320 kills
        self.assertAlmostEqual(grader.hs_pct(low, "2026-11-20"), 0.5)
        self.assertEqual(m("hs", "Maps 1-2", 16.5, low, "2026-11-20"), grader.HS_HIGH_SHRINK)
        self.assertEqual(m("hs", "Maps 1-2", 16.5, high, "2026-11-20"), 1.0)
        self.assertEqual(m("hs", "Maps 1-2", 15.5, low, "2026-11-20"), 1.0)
        self.assertEqual(m("hs", "Map 1", 16.5, low, "2026-11-20"), 1.0)
        self.assertEqual(m("hs", "Maps 1-2", 16.5, self.player(16, 8, n=3), "2026-11-20"), 1.0)  # under 150 kills
        self.assertEqual(m("hs", "Maps 1-2", 16.5, low, "2026-11-03"), 1.0)  # only earlier logs count

    def test_lowers_projection(self):
        p = self.player(16, 8)
        g = grader.Grader([p], {})
        lo = g.grade(p, "kills", 30.5, "Opp", "Team A", before="2026-11-20")
        hi = g.grade(p, "kills", 31.5, "Opp", "Team A", before="2026-11-20")
        self.assertAlmostEqual(hi["proj"] / lo["proj"], grader.HIGH_LINE_SHRINK / grader.KILLS_LOW_LIFT, delta=0.01)
        a = g.grade(p, "hs", 15.5, "Opp", "Team A", before="2026-11-20")
        b = g.grade(p, "hs", 16.5, "Opp", "Team A", before="2026-11-20")
        self.assertAlmostEqual(b["proj"] / a["proj"], grader.HS_HIGH_SHRINK, delta=0.01)


class Pace(unittest.TestCase):
    """High-kill matchup boost (grader.PACE_*): both teams' players average PACE_AT+ kills per Maps 1-2 series."""
    def _players(self, ka, kb, n=6):
        ps = []
        for t, k in (("Alpha", ka), ("Bravo", kb)):
            for j in range(5):
                logs = []
                for i in range(n):
                    for m in (1, 2):
                        logs.append({"mid": "%s%d" % (t, i), "n": m, "date": "2026-12-%02d" % (i + 1), "kills": k / 2, "rd": 22, "opp": "X"})
                ps.append({"name": "%s%d" % (t, j), "team": t, "logs": logs})
        return ps

    def test_constants_match_model_js(self):
        js = open(os.path.join(ROOT, "model.js"), encoding="utf-8").read()
        import grader as g
        for k in ("PACE_AT", "PACE_BOOST", "PACE_N", "PACE_MIN_SERIES"):
            m = re.search(k + r"=([0-9.]+)", js)
            self.assertIsNotNone(m, k)
            self.assertEqual(float(m.group(1)), float(getattr(g, k)), k)

    def test_rule(self):
        import grader as g
        hi = Grader(self._players(30, 29), {})
        self.assertEqual(hi.pace_mult("Alpha", "Bravo", "Maps 1-2", "2026-12-20"), g.PACE_BOOST)
        self.assertEqual(hi.pace_mult("Alpha", "Bravo", "Map 1", "2026-12-20"), 1.0)            # Maps 1-2 only
        self.assertEqual(hi.pace_mult("Alpha", "Bravo", "Maps 1-2", "2026-12-03"), 1.0)         # under 4 series before
        self.assertEqual(hi.pace_mult("Alpha", "Nobody", "Maps 1-2", "2026-12-20"), 1.0)
        lo = Grader(self._players(30, 25), {})
        self.assertEqual(lo.pace_mult("Alpha", "Bravo", "Maps 1-2", "2026-12-20"), 1.0)         # both teams must qualify


class Odds(unittest.TestCase):
    """Match-odds step (grader.ODDS_STR / odds_mult, model.js oddsMult / oddsPw)."""
    def test_rule(self):
        self.assertEqual(grader.odds_mult(None, "Maps 1-2"), 1.0)
        self.assertEqual(grader.odds_mult(0.8, "Map 1"), 1.0)
        self.assertAlmostEqual(grader.odds_mult(0.5, "Maps 1-2"), 1.0)
        self.assertAlmostEqual(grader.odds_mult(0.75, "Maps 1-2"), 1 + grader.ODDS_STR * 0.5)
        self.assertAlmostEqual(grader.odds_mult(0.25, "Maps 1-2"), 1 - grader.ODDS_STR * 0.5)

    def test_js_same(self):
        import subprocess
        js = ("const M=require(process.argv[1]+'/model.js');const rows=[{n1:'Alpha Esports',n2:'Bravo',p:[0.6,0.5],dec:[1.6,2.4]}];"
              "console.log(JSON.stringify([M.ODDS_STR,M.oddsMult(0.75,'Maps 1-2'),M.oddsMult(0.75,'Map 1'),M.oddsMult(null,'Maps 1-2'),"
              "M.oddsPw(rows,'Alpha','Bravo','x'),M.oddsPw(rows,'Bravo','Alpha','x'),M.oddsPw(rows,'Alpha','Bravo','a + b')]))")
        out = json.loads(subprocess.run(["node", "-e", js, ROOT], capture_output=True, text=True, check=True).stdout)
        self.assertEqual(out[0], grader.ODDS_STR)
        self.assertAlmostEqual(out[1], grader.odds_mult(0.75, "Maps 1-2"))
        self.assertEqual(out[2], 1)
        self.assertEqual(out[3], 1)
        self.assertAlmostEqual(out[4], 0.6 / 1.1)
        self.assertAlmostEqual(out[5], 0.5 / 1.1)
        self.assertIsNone(out[6])
