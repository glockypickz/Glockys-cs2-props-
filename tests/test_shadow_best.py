"""Shadow X (shadow_best.py, "shadow-best-v1"): walk-forward fit (earlier CT days only), soft-opponent rule, market priced
before the start, and shadow_x never touching the live lock, shadow_s, REGRADE_TAG or MODEL_VERSION."""
import copy, datetime, os, sys, unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
os.chdir(os.path.join(os.path.dirname(__file__), ".."))
from grader import Grader
import grader
import scout_model as SM
import shadow
import shadow_best as SB
from test_scout import world

UTC = datetime.timezone.utc


def mo_before(day="2026-10-20", p=0.60):
    return {"p": [p, 1 - p], "at": day + "T12:00:00+00:00"}


def entry(day="2026-10-20", player="a0", line=30.5, scout=31.0, act=None, pick="OVER", book="PrizePicks", mo=None, ev="online"):
    e = {"book": book, "player": player, "team": "Alpha", "opponent": "Beta", "stat": "Kills",
         "start": day + "T18:00:00Z", "line": line,
         "lock": {"line": line, "proj": 30.0, "grade": "C", "pick": pick, "model": "v1f", "ev": ev},
         "shadow_s": {"model": "shadow-scout-v1", "proj": scout, "pick": "OVER", "line": line, "ev": ev}}
    if mo is not None:
        e["lock"]["mo"] = mo
    if act is not None:
        e["result"] = {"act": act, "outcome": "hit"}
    return e


class ShadowBestTests(unittest.TestCase):
    def setUp(self):
        self.pl = world()
        self.gr = Grader(self.pl, {"Alpha": 10, "Beta": 20})
        self.sg = SM.ScoutGrader(self.gr)

    def sb(self, hist=(), **kw):
        return SB.ShadowBest(self.gr, self.sg, history=list(hist), params=dict(SB.load_params(), **kw))

    def test_params_file(self):
        c = SB.load_params()
        self.assertEqual(c["model"], "shadow-best-v1")
        self.assertEqual(c["feats"], ["oppadj", "oppgive", "rating", "kast", "mkt"])
        self.assertAlmostEqual(c["soft_opp_x_min"], 0.0162)
        self.assertEqual(c["grade_scale_over"][0], [0.56, "A"])
        self.assertEqual(c["grade_scale_under"][0], [0.62, "F"])
        self.assertEqual(c["soft_opp_letter"], "C")
        self.assertEqual(c["soft_opp_ev"], "online")
        self.assertAlmostEqual(c["over_p_min"], 0.53)
        self.assertTrue(c["over_require_mkt"])

    def test_ridge_recovers_effect(self):
        rows = [{"base": 20.0, "act": 20.0 * (1 + 0.1 * x), "feat": {"a": x, "b": 0.0}} for x in (-1, -0.5, 0, 0.5, 1) * 40]
        W = SB.ridge_fit(rows, ["a", "b"], 1.0, [-0.8, 2.0])
        self.assertGreater(W["w"][0], 0.03)
        self.assertAlmostEqual(W["w"][1], 0.0, places=6)
        self.assertGreater(SB.scale_of({"a": 1.0, "b": None}, W, ["a", "b"]), 1.0)

    def test_fit_uses_earlier_days_only(self):
        sb = self.sb(min_rows_per_stat=10, bias_min_rows=5)
        rows = []
        for d, ratio in (("2026-10-01", 1.2), ("2026-10-02", 1.2), ("2026-10-03", 0.5)):
            for i in range(12):
                for st in ("kills", "hs"):
                    rows.append({"day": d, "st": st, "period": "Maps 1-2", "base": 20.0, "line": 20.0, "act": 20.0 * ratio,
                                 "feat": {"oppadj": 0.01 * i, "oppgive": None, "rating": None, "kast": None, "mkt": None}})
        sb._train = rows
        W, bias, n = sb.fit_for("2026-10-03")
        self.assertEqual(n, 48)                                 # Oct 3 rows are not used for Oct 3
        self.assertAlmostEqual(bias[("kills", "Maps 1-2")], 0.2, places=9)
        sb2 = self.sb(min_rows_per_stat=10, bias_min_rows=5)
        sb2._train = [r for r in rows if r["day"] < "2026-10-03"] + [dict(r, act=999.0) for r in rows if r["day"] == "2026-10-03"]
        W2, bias2, _ = sb2.fit_for("2026-10-03")                # changing the same day's results moves nothing
        self.assertEqual(bias, bias2)
        self.assertEqual(W["kills"]["w"], W2["kills"]["w"])

    def test_no_fit_until_enough_rows(self):
        W, bias, n = self.sb().fit_for("2026-10-20")
        self.assertIsNone(W)
        self.assertEqual(n, 0)
        g = self.sb().grade_entry(entry(scout=33.0, mo=mo_before()))
        self.assertEqual(g["model"], "shadow-best-v1")
        self.assertEqual(g["proj"], 33.0)                       # scout projection as-is with no history
        self.assertEqual(g["pick"], "OVER")
        self.assertIn(g["tier"], ("EDGE", "NO EDGE"))
        self.assertEqual(g["tier"], "EDGE" if g["p_pick"] >= 0.53 else "NO EDGE")
        self.assertEqual(g["grade"], SB.letter_from_p(g["p_pick"], g["pick"]))

    def test_soft_opp_flip_singles_only(self):
        sb = self.sb()
        sb.soft_opp_x = lambda e, ev: 0.05
        g = sb.grade_entry(entry(scout=25.0))
        self.assertEqual(g["pick"], "OVER")
        self.assertTrue(g["soft_opp"])
        sb.soft_opp_x = lambda e, ev: 0.0
        g = sb.grade_entry(entry(scout=25.0))
        self.assertEqual(g["pick"], "UNDER")
        self.assertFalse(g["soft_opp"])
        sb = self.sb()
        sb.soft_opp_x = lambda e, ev: 0.05
        c = entry(player="a0 + a1", line=60.5, scout=50.0)
        g = sb.grade_entry(c)
        self.assertEqual(g["pick"], "UNDER")                     # combos are never flipped
        self.assertTrue(g.get("combo"))
        # LAN singles are not soft-flipped (the rule is online only)
        g = sb.grade_entry(entry(scout=25.0, ev="lan"))
        self.assertEqual(g["pick"], "UNDER")
        self.assertFalse(g["soft_opp"])

    def test_market_only_if_priced_before_start(self):
        e = entry(mo={"p": [0.7, 0.3], "at": "2026-10-20T12:00:00+00:00"})
        self.assertAlmostEqual(SB.mkt_of(e), 0.2)
        e["lock"]["mo"]["at"] = "2026-10-20T19:00:00+00:00"
        self.assertIsNone(SB.mkt_of(e))
        self.assertIsNone(SB.mkt_of(entry()))

    def test_features_no_lookahead(self):
        f1 = self.sb().features(entry(day="2026-10-10"))
        pl2 = copy.deepcopy(self.pl)
        for p in pl2:
            for l in p["logs"]:
                if l["date"] >= "2026-10-10":
                    l["kills"], l["d"] = 60, 40
        gr2 = Grader(pl2, {"Alpha": 10, "Beta": 20})
        sg2 = SM.ScoutGrader(gr2)
        # the scout's league deaths-per-round constant is computed over the whole players file (scout_model.ScoutData);
        # in production that file only holds finished maps, so hold it fixed here and check the match-day maps do not count
        sg2.S.league_dpr = self.sg.S.league_dpr
        f2 = SB.ShadowBest(gr2, sg2, history=[]).features(entry(day="2026-10-10"))
        for k in f1:
            self.assertAlmostEqual(f1[k] or 0.0, f2[k] or 0.0, places=9)

    def test_skips(self):
        e = entry(); del e["lock"]
        self.assertIn("skipped", self.sb().grade_entry(e))
        e = entry(); e["shadow_s"] = {"skipped": "x"}
        self.assertIn("skipped", self.sb().grade_entry(e))

    def test_training_rows_from_history(self):
        hist = [entry(day="2026-11-25", act=33.0), entry(day="2026-11-25"), entry(day="2026-11-20", act=33.0)]
        sb = self.sb(hist)
        rows = sb.train_rows()
        self.assertEqual(len(rows), 1)                          # unsettled and pre-train_since rows are left out
        self.assertEqual(rows[0]["base"], 31.0)

    def test_letter_scale(self):
        # Overs are A/B/C; Unders are F/D. Same P cuts do not apply across sides.
        self.assertEqual([SB.letter_from_p(p, "OVER") for p in (0.70, 0.56, 0.53, 0.52, 0.40)],
                         ["A", "A", "B", "C", "C"])
        self.assertEqual([SB.letter_from_p(p, "UNDER") for p in (0.70, 0.62, 0.619, 0.53, 0.40)],
                         ["F", "F", "D", "D", "D"])
        # an Over at 54% (at/above Underdog 53%, below PrizePicks 57.7%) is B, not D or F
        self.assertEqual(SB.letter_from_p(0.54, "OVER"), "B")
        # an Under at the same 54% is D, not B
        self.assertEqual(SB.letter_from_p(0.54, "UNDER"), "D")
        # a soft-flipped Over (residual P(over) well under 0.53) is C, never D or F, and stays NO EDGE
        self.assertEqual(SB.letter_from_p(0.40, "OVER"), "C")
        sb = self.sb()
        sb.soft_opp_x = lambda e, ev: 0.05
        g = sb.grade_entry(entry(scout=25.0))
        self.assertEqual(g["pick"], "OVER")
        self.assertTrue(g["soft_opp"])
        self.assertLess(g["p_pick"], 0.53)
        self.assertEqual(g["grade"], "C")
        self.assertEqual(g["tier"], "NO EDGE")
        self.assertNotIn(g["grade"], ("D", "F"))
        # the EDGE tier still follows P(pick) >= 0.53, not the letter
        sb.soft_opp_x = lambda e, ev: 0.0
        g = sb.grade_entry(entry(scout=33.0, mo=mo_before()))
        self.assertEqual(g["tier"], "EDGE" if g["p_pick"] >= 0.53 else "NO EDGE")
        if not g["soft_opp"]:
            self.assertEqual(g["grade"], SB.letter_from_p(g["p_pick"], g["pick"]))
            if g["pick"] == "OVER":
                self.assertIn(g["grade"], ("A", "B", "C"))
            else:
                self.assertIn(g["grade"], ("D", "F"))


    def test_raw_over_needs_p_and_market(self):
        sb = self.sb()
        sb.soft_opp_x = lambda e, ev: 0.0
        # a clear Over with a pre-start market price stays Over
        g = sb.grade_entry(entry(scout=33.0, mo=mo_before()))
        self.assertEqual(g["pick"], "OVER")
        self.assertFalse(g["soft_opp"])
        self.assertGreaterEqual(g["p_over"], 0.53)
        self.assertIn(g["grade"], ("A", "B"))
        # the same Over with no market price flips to Under
        g = sb.grade_entry(entry(scout=33.0))
        self.assertEqual(g["pick"], "UNDER")
        self.assertFalse(g["soft_opp"])
        self.assertIn(g["grade"], ("D", "F"))
        # a market priced after the start is treated as missing
        g = sb.grade_entry(entry(scout=33.0, mo={"p": [0.6, 0.4], "at": "2026-10-20T19:00:00+00:00"}))
        self.assertEqual(g["pick"], "UNDER")
        # a thin Over (projection just over the line, P(over) < 0.53) flips to Under even with a market price
        g = sb.grade_entry(entry(line=30.5, scout=30.6, mo=mo_before()))
        self.assertEqual(g["pick"], "UNDER")
        self.assertFalse(g["soft_opp"])
        self.assertLess(g["p_over"], 0.53)
        self.assertIn(g["grade"], ("D", "F"))

    def test_shadow_x_never_touches_lock_and_saved_once(self):

        shadow._BEST.clear()
        shadow._BEST[id(self.gr)] = self.sb()
        shadow._SCOUT.clear()
        shadow._SCOUT[id(self.gr)] = self.sg
        e = entry()
        del e["shadow_s"]
        lock0 = copy.deepcopy(e["lock"])
        now = datetime.datetime(2026, 10, 20, 12, tzinfo=UTC)
        t0 = datetime.datetime(2026, 10, 20, 18, tzinfo=UTC)
        shadow.apply(self.gr, e, now, t0)
        self.assertEqual(e["lock"], lock0)
        self.assertIn("shadow_x", e)
        s0, x0 = copy.deepcopy(e["shadow_s"]), copy.deepcopy(e["shadow_x"])
        if not x0.get("skipped"):
            self.assertEqual(x0["model"], "shadow-best-v1")
            self.assertEqual(x0["base_proj"], s0["proj"])
        e["shadow_s"]["proj"] = 99.0
        shadow.apply(self.gr, e, now + datetime.timedelta(hours=1), t0)
        self.assertEqual(e["shadow_x"], x0)                     # saved once, never overwritten
        e2 = entry()
        shadow.apply(self.gr, e2, t0 + datetime.timedelta(minutes=1), t0)
        self.assertNotIn("shadow_x", e2)                        # started: nothing written
        self.assertEqual(grader.MODEL_VERSION, "v1f")
        import fetch_lines
        self.assertEqual(fetch_lines.REGRADE_TAG, "h2h-2")
        shadow._BEST.clear()


if __name__ == "__main__":
    unittest.main()
