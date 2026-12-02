"""Live soft-opponent rule: Under -> Over against opponents that give up a lot of kills; upcoming, unsettled locks only."""
import copy, datetime, os, sys, unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
os.chdir(os.path.join(os.path.dirname(__file__), ".."))
import grader
from grader import Grader
import scout_model as SM
import fetch_lines as fl
from test_scout import world


class SoftOppLive(unittest.TestCase):
    def setUp(self):
        self.pl = world()
        self.gr = Grader(self.pl, {"Alpha": 10, "Beta": 20})
        self.saved = dict(grader.SOFT_OPP)

    def tearDown(self):
        grader.SOFT_OPP.clear()
        grader.SOFT_OPP.update(self.saved)

    def _grade(self, line=60.5, ev="online", period=None):
        return self.gr.grade(self.pl[0], "kills", line, "Beta", "Alpha", "PrizePicks", None, before="2026-10-20", period=period, ev=ev, maps=[])

    def test_x_opp_matches_scout_features(self):
        for ev in ("online", "lan"):
            f = SM.features(self.gr._scout(), self.pl[0], "Alpha", "Beta", "2026-10-20", "Maps 1-2", ev)
            self.assertAlmostEqual(self.gr.soft_opp_x(self.pl[0], "Beta", "2026-10-20", ev), f["x_opp"], places=9)

    def test_no_lookahead(self):
        a = self.gr.soft_opp_x(self.pl[0], "Beta", "2026-10-10", "online")
        pl2 = copy.deepcopy(self.pl)
        for p in pl2:
            for l in p["logs"]:
                if l["date"] >= "2026-10-10":
                    l["d"] = 40
        gr2 = Grader(pl2, {"Alpha": 10, "Beta": 20})
        self.assertAlmostEqual(a, gr2.soft_opp_x(pl2[0], "Beta", "2026-10-10", "online"), places=9)

    def test_under_flips_to_over_only_when_soft(self):
        grader.SOFT_OPP["x_opp_min"] = 9.0
        base = self._grade()
        self.assertEqual(base["pick"], "UNDER")
        self.assertFalse(base["soft_opp"]["applied"])
        grader.SOFT_OPP["x_opp_min"] = -9.0
        r = self._grade()
        self.assertEqual(r["pick"], "OVER")
        self.assertTrue(r["soft_opp"]["applied"])
        self.assertEqual(r["soft_opp"]["pre_pick"], "UNDER")
        self.assertEqual(r["proj"], base["proj"])               # projection unchanged
        self.assertAlmostEqual(r["p_pick"], r["p_over"], places=6)
        self.assertEqual(r["model"], "v1f")
        # an Over stays an Over and is not marked as flipped
        o = self._grade(line=5.5)
        self.assertEqual(o["pick"], "OVER")
        self.assertFalse(o["soft_opp"]["applied"])

    def test_switch_off_is_unchanged(self):
        grader.SOFT_OPP["x_opp_min"] = -9.0
        grader.SOFT_OPP["on"] = False
        r = self._grade()
        self.assertEqual(r["pick"], "UNDER")
        self.assertNotIn("soft_opp", r)

    def test_combo_unchanged(self):
        grader.SOFT_OPP["x_opp_min"] = -9.0
        r = self.gr.grade_combo("a0 + a1", "Alpha", "kills", 120.5, "Beta", "PrizePicks", None, before="2026-10-20", ev="online", maps=[])
        self.assertEqual(r["pick"], "UNDER")

    def test_regrade_only_upcoming_unsettled(self):
        tag = grader.SOFT_OPP["tag"]
        old = {"model": grader.MODEL_VERSION, "rg": fl.REGRADE_TAG, "pick": "UNDER", "grade": "F", "swp": grader.SWEEP["tag"]}
        self.assertTrue(fl.needs_regrade({"lock": dict(old)}))                       # upcoming, no tag: regrade once
        self.assertFalse(fl.needs_regrade({"lock": dict(old, sopp=tag)}))            # already tagged
        self.assertFalse(fl.needs_regrade({"lock": dict(old), "result": {"act": 33}}))   # settled: never
        self.assertEqual(fl.REGRADE_TAG, "h2h-2")
        self.assertEqual(grader.MODEL_VERSION, "v1f")
        # started props are never touched, even when the lock lacks the tag
        e = {"book": "PrizePicks", "player": "a0", "team": "Alpha", "opponent": "Beta", "stat": "Kills",
             "start": "2026-10-20T18:00:00Z", "line": 60.5, "lock": dict(old)}
        before = copy.deepcopy(e["lock"])
        t0 = datetime.datetime(2026, 10, 20, 18, tzinfo=datetime.timezone.utc)
        fl.try_lock(self.gr, e, t0 + datetime.timedelta(minutes=5), t0)
        self.assertEqual(e["lock"], before)


if __name__ == "__main__":
    unittest.main()
