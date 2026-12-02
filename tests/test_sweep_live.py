"""Live sweep rule (grader.SWEEP): on a Bo3 an Over with P(team swept) >= 0.30 becomes Under, with a map-and-sweep exception for
single props; works after the soft-opponent rule (sweep wins on a conflict); upcoming, unsettled locks only."""
import copy, datetime, os, sys, unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
os.chdir(os.path.join(os.path.dirname(__file__), ".."))
import grader
from grader import Grader
import scout_sweep as SW
import fetch_lines as fl
from test_scout import world


class FakePred:
    """Stands in for SweepPredictor: fixed P(swept) and a fixed exception answer."""
    def __init__(self, p_swept, keep=False):
        self.p_swept, self.keep, self.ex_calls = p_swept, keep, 0

    def predict(self, team, opp, day, ev=None, bo=3):
        if bo != 3 or self.p_swept is None:
            return None
        return {"p_20": 0.6, "p_sweep": 0.3, "p_swept": self.p_swept, "pw": 0.5}

    def exception(self, p, team, day, veto, stat_key, nmaps, line, cfg=None):
        self.ex_calls += 1
        return {"keep": self.keep, "map_rel": 0.05, "map_n": 12, "map_ok": 2, "sweep_hit": 0.6, "sweep_n": 6, "sweep_mean": 70.0}


class SweepLive(unittest.TestCase):
    def setUp(self):
        self.pl = world()
        self.gr = Grader(self.pl, {"Alpha": 10, "Beta": 20})
        self.gr._games = []
        self.saved = (dict(grader.SWEEP), dict(grader.SOFT_OPP))
        grader.SOFT_OPP["x_opp_min"] = 9.0   # soft rule off unless a test turns it on

    def tearDown(self):
        grader.SWEEP.clear(); grader.SWEEP.update(self.saved[0])
        grader.SOFT_OPP.clear(); grader.SOFT_OPP.update(self.saved[1])

    def _grade(self, line=5.5, period=None):
        return self.gr.grade(self.pl[0], "kills", line, "Beta", "Alpha", "PrizePicks", None, before="2026-10-20", period=period, ev="online", maps=[])

    def test_constants_and_untouched_versions(self):
        self.assertEqual(grader.SWEEP["p_swept_min"], 0.30)
        self.assertEqual((grader.SWEEP["map_rel_min"], grader.SWEEP["map_nmin"], grader.SWEEP["map_need"]), (0.03, 5, 2))
        self.assertEqual((grader.SWEEP["sweep_nmin"], grader.SWEEP["sweep_hit_min"]), (5, 0.50))
        self.assertEqual(grader.SWEEP["tag"], "sweep1")
        self.assertEqual(grader.MODEL_VERSION, "v1f")
        self.assertEqual(fl.REGRADE_TAG, "h2h-2")
        # same numbers as the Shadow S rule
        for k in ("p_swept_min", "map_nmin", "map_need", "map_rel_min", "sweep_nmin", "sweep_hit_min"):
            self.assertEqual(grader.SWEEP[k], SW.DEF[k])

    def test_over_on_likely_swept_team_becomes_under(self):
        grader.SWEEP["on"] = False
        base = self._grade()
        grader.SWEEP["on"] = True
        self.assertEqual(base["pick"], "OVER")
        self.gr._sweep_pred = FakePred(0.31)
        r = self._grade()
        self.assertEqual(r["pick"], "UNDER")
        self.assertTrue(r["sweep"]["under"])
        self.assertFalse(r["sweep"]["exception"])
        self.assertEqual(r["sweep"]["pre_pick"], "OVER")
        self.assertEqual(r["proj"], base["proj"])                                  # projection unchanged
        self.assertAlmostEqual(r["p_pick"], 1 - base["p_over"], places=4)           # P(Under) = 1 - P(Over) (pushes already removed)
        self.assertAlmostEqual(r["edge_pp"], (1 - base["p_over"] - r["be"]) * 100, places=1)
        self.assertEqual(r["model"], "v1f")
        self.assertIn("Likely-swept team", r["flag"])

    def test_below_threshold_unchanged(self):
        self.gr._sweep_pred = FakePred(0.2999)
        r = self._grade()
        self.assertEqual(r["pick"], "OVER")
        self.assertFalse(r["sweep"]["under"])
        self.gr._sweep_pred = FakePred(0.30)   # at the cutoff -> Under
        self.assertEqual(self._grade()["pick"], "UNDER")

    def test_under_stays_under_and_is_not_marked(self):
        self.gr._sweep_pred = FakePred(0.9)
        r = self._grade(line=60.5)
        self.assertEqual(r["pick"], "UNDER")
        self.assertFalse(r["sweep"]["under"])
        self.assertEqual(r["sweep"]["pre_pick"], "UNDER")

    def test_exception_keeps_over_single_only(self):
        fp = FakePred(0.5, keep=True)
        self.gr._sweep_pred = fp
        r = self._grade()
        self.assertEqual(r["pick"], "OVER")
        self.assertTrue(r["sweep"]["exception"])
        self.assertFalse(r["sweep"]["under"])
        self.assertEqual(fp.ex_calls, 1)
        fp2 = FakePred(0.5, keep=True)           # combos have no exception
        self.gr._sweep_pred = fp2
        c = self.gr.grade_combo("a0 + a1", "Alpha", "kills", 5.5, "Beta", "PrizePicks", None, before="2026-10-20", ev="online", maps=[])
        self.assertEqual(c["pick"], "UNDER")
        self.assertTrue(c["sweep"]["under"])
        self.assertEqual(fp2.ex_calls, 0)

    def test_sweep_wins_over_soft_opponent(self):
        grader.SOFT_OPP["x_opp_min"] = -9.0     # every opponent is soft: Under -> Over first
        self.gr._sweep_pred = FakePred(0.0)
        r = self._grade(line=60.5)
        self.assertEqual(r["pick"], "OVER")
        self.assertTrue(r["soft_opp"]["applied"])
        self.gr._sweep_pred = FakePred(0.5)     # likely swept: sweep puts it back to Under
        r = self._grade(line=60.5)
        self.assertTrue(r["soft_opp"]["applied"])
        self.assertEqual(r["pick"], "UNDER")
        self.assertTrue(r["sweep"]["under"])
        self.assertEqual(r["sweep"]["pre_pick"], "OVER")
        self.gr._sweep_pred = FakePred(0.5, keep=True)   # exception: the soft-opponent Over stays
        r = self._grade(line=60.5)
        self.assertEqual(r["pick"], "OVER")
        self.assertTrue(r["sweep"]["exception"])

    def test_map1_is_covered_and_nmaps_is_one(self):
        seen = {}
        fp = FakePred(0.5, keep=False)
        orig = fp.exception
        fp.exception = lambda *a, **k: (seen.update(n=a[5]), orig(*a, **k))[1]
        self.gr._sweep_pred = fp
        self.assertEqual(self._grade(period="Map 1")["pick"], "UNDER")
        self.assertEqual(seen["n"], 1)
        self._grade()
        self.assertEqual(seen["n"], 2)

    def test_only_best_of_3(self):
        self.gr._sweep_pred = FakePred(0.9)
        for bo in (1, 5):
            self.gr._games = [{"team1": "Alpha", "team2": "Beta", "start": "2026-10-20T12:00:00Z", "bo": bo}]
            r = self._grade()
            self.assertEqual(r["pick"], "OVER")
            self.assertEqual(r["sweep"]["bo"], bo)
            self.assertIsNone(r["sweep"]["p_swept"])
        self.gr._games = [{"team1": "Alpha", "team2": "Beta", "start": "2026-10-20T12:00:00Z", "bo": 3}]
        self.assertEqual(self._grade()["pick"], "UNDER")
        # a Bo1 for the same pair on another day does not make today's match a Bo1
        self.gr._games = [{"team1": "Beta", "team2": "Alpha", "start": "2026-10-05T12:00:00Z", "bo": 1}]
        self.assertEqual(self.gr.best_of("Alpha", "Beta", "2026-10-20"), 3)

    def test_thin_fit_or_error_leaves_pick_alone(self):
        self.gr._sweep_pred = FakePred(None)
        r = self._grade()
        self.assertEqual(r["pick"], "OVER")
        self.assertIsNone(r["sweep"]["p_swept"])

        class Boom(FakePred):
            def predict(self, *a, **k):
                raise RuntimeError("x")
        self.gr._sweep_pred = Boom(0.9)
        self.assertEqual(self._grade()["pick"], "OVER")

    def test_switch_off_is_unchanged(self):
        grader.SWEEP["on"] = False
        self.gr._sweep_pred = FakePred(0.9)
        r = self._grade()
        self.assertEqual(r["pick"], "OVER")
        self.assertNotIn("sweep", r)

    def test_real_predictor_is_past_only_and_matches_scout_predictor(self):
        grader.SWEEP.update({"min_train": 4, "min_sweep_train": 2, "p_swept_min": 0.0})
        a = self.gr.sweep_pred().predict("Alpha", "Beta", "2026-10-10", "online", 3)
        self.assertIsNotNone(a)
        S = self.gr._scout()
        from scout_model import DEF, veto_top
        ref = SW.SweepPredictor(S, self.gr, {"sweep": {"min_train": 4, "min_sweep_train": 2}}, veto_top=veto_top, hyper=dict(DEF))
        self.assertAlmostEqual(a["p_swept"], ref.predict("Alpha", "Beta", "2026-10-10", "online", 3)["p_swept"], places=12)
        pl2 = copy.deepcopy(self.pl)
        for p in pl2:
            for l in p["logs"]:
                if l["date"] >= "2026-10-10":
                    l["rw"] = 13 if l["rw"] < 13 else 5     # flip every result on / after the match day
        gr2 = Grader(pl2, {"Alpha": 10, "Beta": 20})
        gr2._games = []
        b = gr2.sweep_pred().predict("Alpha", "Beta", "2026-10-10", "online", 3)
        self.assertAlmostEqual(a["p_swept"], b["p_swept"], places=12)
        r = self._grade()      # whole path with the real predictor: p_swept recorded, rule applied at p_swept_min = 0
        self.assertIsNotNone(r["sweep"]["p_swept"])
        self.assertIn(r["pick"], ("OVER", "UNDER"))

    def test_regrade_only_upcoming_unsettled(self):
        s, t = grader.SWEEP["tag"], grader.SOFT_OPP["tag"]
        old = {"model": grader.MODEL_VERSION, "rg": fl.REGRADE_TAG, "pick": "OVER", "grade": "C", "sopp": t}
        self.assertTrue(fl.needs_regrade({"lock": dict(old)}))                          # upcoming, no sweep tag: regrade once
        self.assertFalse(fl.needs_regrade({"lock": dict(old, swp=s)}))                  # already tagged
        self.assertTrue(fl.needs_regrade({"lock": dict(old, swp=s, sopp=None)}))        # soft-opp tag still works
        self.assertFalse(fl.needs_regrade({"lock": dict(old), "result": {"act": 33}}))  # settled: never
        grader.SWEEP["on"] = False
        self.assertFalse(fl.needs_regrade({"lock": dict(old)}))                         # rule off: nothing to regrade
        grader.SWEEP["on"] = True
        e = {"book": "PrizePicks", "player": "a0", "team": "Alpha", "opponent": "Beta", "stat": "Kills",
             "start": "2026-10-20T18:00:00Z", "line": 5.5, "lock": dict(old)}
        before = copy.deepcopy(e["lock"])
        t0 = datetime.datetime(2026, 10, 20, 18, tzinfo=datetime.timezone.utc)
        fl.try_lock(self.gr, e, t0 + datetime.timedelta(minutes=5), t0)                 # started: never touched
        self.assertEqual(e["lock"], before)
        e2 = {"book": "PrizePicks", "player": "a0", "team": "Alpha", "opponent": "Beta", "stat": "Kills",
              "start": "2026-10-20T18:00:00Z", "line": 5.5, "lock": dict(old, rg="h2h-2")}
        self.gr._sweep_pred = FakePred(0.5)
        fl.try_lock(self.gr, e2, t0 - datetime.timedelta(hours=2), t0)                  # upcoming: regraded once, tag stored
        self.assertEqual(e2["lock"]["swp"], "sweep1")
        self.assertEqual(e2["lock"]["pick"], "UNDER")
        self.assertEqual(e2["lock"]["sw"], {"p": 0.5, "under": True, "ex": False})
        self.assertEqual(e2["lock"]["model"], "v1f")
        self.assertFalse(fl.needs_regrade(e2))
        self.assertEqual(fl.REGRADE_TAG, "h2h-2")

    def test_started_or_settled_locks_are_not_regraded_by_new_lock_either(self):
        e = {"book": "PrizePicks", "player": "a0", "team": "Alpha", "opponent": "Beta", "stat": "Kills", "start": "2026-10-20T18:00:00Z",
             "line": 5.5, "result": {"act": 40}, "lock": {"model": "v1f", "rg": "h2h-2", "sopp": "sopp1", "pick": "OVER", "grade": "C"}}
        before = copy.deepcopy(e["lock"])
        t0 = datetime.datetime(2026, 10, 20, 18, tzinfo=datetime.timezone.utc)
        fl.try_lock(self.gr, e, t0 - datetime.timedelta(hours=1), t0)    # even if "now" is before start, a settled lock is final
        self.assertEqual(e["lock"], before)


if __name__ == "__main__":
    unittest.main()
