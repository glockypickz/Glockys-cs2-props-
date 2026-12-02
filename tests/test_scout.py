"""Shadow S (scout_model.py): no look-ahead, owner rules, Map 1 scope, and shadow_s never touching the live lock."""
import copy, datetime, json, os, sys, unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
os.chdir(os.path.join(os.path.dirname(__file__), ".."))
from grader import Grader
import scout_model as SM
import shadow

MAPS = ["Mirage", "Inferno", "Nuke", "Ancient", "Dust2", "Anubis", "Train"]


def logs_for(team_i, opp, day0=1, n_series=14, kill=18, ev="online"):
    out = []
    for i in range(n_series):
        d = "2026-10-%02d" % (day0 + i)
        mid = 1000 * team_i + i
        for n in (1, 2):
            out.append({"date": d, "mid": mid, "n": n, "map": MAPS[(i + n) % 7], "opp": opp if i % 3 else "Other",
                        "kills": kill + (i % 4) - n, "hs": 8 + (i % 3), "d": 15, "a": 3, "adr": 80, "rd": 22, "rw": 13 if i % 2 else 9,
                        "ev": ev})
    return out


def world():
    pl = []
    for j in range(5):
        pl.append({"name": "a%d" % j, "team": "Alpha", "logs": logs_for(1, "Beta", kill=17 + j)})
        pl.append({"name": "b%d" % j, "team": "Beta", "logs": logs_for(2, "Alpha", kill=15 + j)})
    return pl


class ScoutTests(unittest.TestCase):
    def setUp(self):
        self.pl = world()
        self.gr = Grader(self.pl, {"Alpha": 10, "Beta": 20})
        self.S = SM.ScoutData(self.pl, self.gr)

    def test_no_lookahead(self):
        p = self.pl[0]
        f1 = SM.features(self.S, p, "Alpha", "Beta", "2026-10-10", "Maps 1-2", "online")
        pl2 = copy.deepcopy(self.pl)
        for l in pl2[0]["logs"]:
            if l["date"] >= "2026-10-10":
                l["kills"] = 60   # changing the match day or later must not move the projection
        gr2 = Grader(pl2, {"Alpha": 10, "Beta": 20})
        f2 = SM.features(SM.ScoutData(pl2, gr2), pl2[0], "Alpha", "Beta", "2026-10-10", "Maps 1-2", "online")
        self.assertAlmostEqual(f1["kpr"], f2["kpr"], places=9)
        self.assertAlmostEqual(f1["x_opp"], f2["x_opp"], places=9)

    def test_lan_data(self):
        # first 7 series LAN at 30 kills, rest online: LAN data pulls the form toward the LAN maps, off = unchanged
        pl = copy.deepcopy(self.pl)
        for l in pl[0]["logs"]:
            if l["date"] < "2026-10-08":
                l["ev"], l["kills"] = "lan", 30
        gr = Grader(pl, {"Alpha": 10, "Beta": 20})
        S = SM.ScoutData(pl, gr)
        on = SM.features(S, pl[0], "Alpha", "Beta", "2026-10-14", "Maps 1-2", "lan")
        off = SM.features(S, pl[0], "Alpha", "Beta", "2026-10-14", "Maps 1-2", "lan", P={"lan_data": 0})
        onl = SM.features(S, pl[0], "Alpha", "Beta", "2026-10-14", "Maps 1-2", "online")
        self.assertTrue(on["lan_data"]); self.assertFalse(off["lan_data"]); self.assertEqual(on["n_lan_maps"], 14)
        self.assertGreater(on["kpr"], off["kpr"])
        self.assertAlmostEqual(off["kpr"], onl["kpr"], places=12)
        # no look-ahead: LAN maps on or after the match day do not count
        pl2 = copy.deepcopy(pl)
        for l in pl2[0]["logs"]:
            if l["date"] >= "2026-10-14":
                l["ev"], l["kills"] = "lan", 60
        gr2 = Grader(pl2, {"Alpha": 10, "Beta": 20})
        on2 = SM.features(SM.ScoutData(pl2, gr2), pl2[0], "Alpha", "Beta", "2026-10-14", "Maps 1-2", "lan")
        self.assertAlmostEqual(on["kpr"], on2["kpr"], places=12)

    def test_owner_rules(self):
        cfg = SM.load_params()
        self.assertIsNotNone(cfg, "scout_params.json missing")
        self.assertEqual(SM.MODEL, "shadow-scout-v3-opp")
        self.assertEqual(cfg["model"], "shadow-scout-v3-opp")
        self.assertGreater(cfg["hyper"]["w_szn"], 0)          # season window always counts
        self.assertGreater(cfg["hyper"]["w_h2h"], 0)
        # one prior meeting is enough for head-to-head
        p = {"name": "x", "team": "Alpha", "logs": [dict(l, opp="Other") for l in logs_for(3, "Other")]}
        p["logs"][0]["opp"] = "Beta"
        gr = Grader([p], {})
        f = SM.features(SM.ScoutData([p], gr), p, "Alpha", "Beta", "2026-10-30", "Maps 1-2")
        self.assertEqual(f["n_h2h_maps"], 1)
        self.assertIsNotNone(f["kpr_h2h"])

    def test_blowout_state_and_no_lookahead(self):
        self.assertEqual(SM.blow_state({"rd": 18, "rw": 13}, 8), "bw")    # 13-5
        self.assertEqual(SM.blow_state({"rd": 19, "rw": 6}, 8), "cl")     # 6-13
        self.assertEqual(SM.blow_state({"rd": 18, "rw": 5}, 8), "bl")     # 5-13
        p = self.pl[0]
        f1 = SM.features(self.S, p, "Alpha", "Beta", "2026-10-10", "Maps 1-2")
        pl2 = copy.deepcopy(self.pl)
        for l in pl2[0]["logs"]:
            if l["date"] >= "2026-10-10":
                l["rw"], l["kills"] = 13, 50
        gr2 = Grader(pl2, {"Alpha": 10, "Beta": 20})
        f2 = SM.features(SM.ScoutData(pl2, gr2), pl2[0], "Alpha", "Beta", "2026-10-10", "Maps 1-2")
        self.assertAlmostEqual(f1["x_blow"], f2["x_blow"], places=9)
        self.assertEqual(f1["blow"], f2["blow"])


    def test_blowp_on_blow_and_elo_off(self):
        """v2 turns on only the player-specific blowout-KPR term; b_blow and b_elo stay 0."""
        cfg = SM.load_params()
        self.assertIsNotNone(cfg, "scout_params.json missing")
        for key in ("Maps 1-2|kills", "Maps 1-2|hs", "Map 1|kills", "Map 1|hs"):
            c = cfg["coefs"][key]
            self.assertGreater(c["b_blowp"], 0)
            self.assertEqual(c.get("b_blow", 0), 0)
            self.assertEqual(c.get("b_elo", 0), 0)
            self.assertGreater(c["b_opp"], 0)
        p = self.pl[0]
        f = SM.features(self.S, p, "Alpha", "Beta", "2026-10-12", "Maps 1-2")
        P = SM.ScoutGrader(self.gr, players=self.pl).P("Maps 1-2", "kills")
        self.assertGreater(P["b_blowp"], 0)
        self.assertEqual(P["b_blow"], 0)
        self.assertEqual(P["b_elo"], 0)
        on, steps = SM.project(f, "kills", P)
        P0 = dict(P, b_blowp=0.0)
        off, _ = SM.project(f, "kills", P0)
        # x_blowp is typically nonzero; if this sample is exactly 0 the projections still match and that's ok
        if abs(f["x_blowp"]) > 1e-12:
            self.assertNotAlmostEqual(on, off, places=6)
            labels = [lbl for lbl, _ in steps]
            self.assertIn("Blowout (player)", labels)
        # live lock / model tag must be untouched by this file
        import fetch_lines, grader
        self.assertEqual(fetch_lines.REGRADE_TAG, "h2h-2")
        self.assertEqual(grader.MODEL_VERSION, "v1f")

    def test_map1_scope(self):
        p = self.pl[0]
        f12 = SM.features(self.S, p, "Alpha", "Beta", "2026-10-12", "Maps 1-2")
        f1 = SM.features(self.S, p, "Alpha", "Beta", "2026-10-12", "Map 1")
        self.assertEqual(f12["nmaps"], 2)
        self.assertEqual(f1["nmaps"], 1)
        m12, _ = SM.project(f12, "kills")
        m1, _ = SM.project(f1, "kills")
        self.assertAlmostEqual(m12, 2 * m1, places=6)

    def test_scout_pick_is_simple_proj_rule(self):
        """Shadow S pick is Over when unrounded mu >= line (tie = Over); letters use P(chosen side)."""
        self.assertEqual(SM.pick_from_proj(30.5, 30.5), "OVER")
        self.assertEqual(SM.pick_from_proj(30.6, 30.5), "OVER")
        self.assertEqual(SM.pick_from_proj(30.47, 30.5), "UNDER")
        self.assertEqual(SM.pick_from_proj(30.4, 30.5), "UNDER")
        # mu just under the line rounds to the line for display, but the backtest / Scout pick is Under.
        # Live _v1_result is unchanged: it still uses the rounded proj and residual P(side) and takes Over.
        r = SM.scout_result(30.47, 30.5, "kills", "PrizePicks", None, period="Maps 1-2")
        self.assertEqual(r["pick"], "UNDER")
        po = SM.scout_p_over(30.47, 30.5, "kills", "Maps 1-2")
        self.assertAlmostEqual(r["p_over"], po, places=4)
        self.assertAlmostEqual(r["p_pick"], 1.0 - po, places=4)
        live = self.gr._v1_result(30.47, 30.5, "kills", "PrizePicks", None, period="Maps 1-2")
        self.assertEqual(live["pick"], "OVER")
        # Recalibrated P(side) is nearly 0.5 at a typical line, so a PrizePicks prop
        # (break-even 57.7%) with mu at the line is F — not a mid letter from the live residual P.
        at_line = SM.scout_result(30.5, 30.5, "kills", "PrizePicks", None, period="Maps 1-2")
        self.assertEqual(at_line["pick"], "OVER")
        self.assertEqual(at_line["grade"], "F")
        self.assertLess(at_line["p_pick"], at_line["be"])
        self.assertAlmostEqual(SM.scout_p_over(30.5, 30.5, "kills", "Maps 1-2"), 0.51006, places=4)
        # existing C+ cap still applies when the calibrated letter would be A/B (extreme z)
        capped = SM.scout_result(80.0, 30.5, "kills", "PrizePicks", None, period="Maps 1-2", ev="lan")
        self.assertEqual(capped["pick"], "OVER")
        self.assertEqual(capped["grade"], "C+")
        self.assertTrue(capped["grade_cap"]["applied"])
        uncapped = SM.scout_result(80.0, 30.5, "kills", "PrizePicks", None, period="Maps 1-2", ev="online")
        self.assertEqual(uncapped["pick"], "OVER")
        self.assertIn(uncapped["grade"], ("A+", "A", "B+", "B"))
        # live path must still be _v1_result (not scout_result); REGRADE_TAG / live model stay put
        import fetch_lines, grader, inspect
        src = inspect.getsource(grader.Grader._v1_result)
        self.assertIn("po > pu", src)
        self.assertNotIn("pick_from_proj", src)
        self.assertNotIn("scout_result", src)
        self.assertNotIn("scout_p_over", src)
        import inspect as _insp
        ssrc = _insp.getsource(SM.scout_result)
        self.assertIn("scout_p_over", ssrc)
        self.assertNotIn("residual_probs(", ssrc)
        self.assertEqual(fetch_lines.REGRADE_TAG, "h2h-2")
        self.assertEqual(grader.MODEL_VERSION, "v1f")

    def test_soft_opponent_rule_is_scout_only(self):
        """Soft opponent (x_opp >= x_opp_min) -> Shadow S picks Over, never Under. Projection and live grader unchanged."""
        T = SM.soft_opp()["x_opp_min"]
        self.assertEqual(SM.pick_from_proj(20.0, 30.5), "UNDER")
        self.assertEqual(SM.pick_from_proj(20.0, 30.5, T - 0.001), "UNDER")
        self.assertEqual(SM.pick_from_proj(20.0, 30.5, T), "OVER")
        self.assertEqual(SM.pick_from_proj(20.0, 30.5, T + 0.1), "OVER")
        self.assertEqual(SM.pick_from_proj(40.0, 30.5, T + 0.1), "OVER")
        self.assertEqual(SM.pick_from_proj(20.0, 30.5, None), "UNDER")   # combos / unknown opponent: unchanged
        r = SM.scout_result(20.0, 30.5, "kills", "PrizePicks", None, period="Maps 1-2", x_opp=T + 0.05)
        self.assertEqual(r["pick"], "OVER")
        self.assertTrue(r["soft_opp"])
        r2 = SM.scout_result(20.0, 30.5, "kills", "PrizePicks", None, period="Maps 1-2", x_opp=T - 0.05)
        self.assertEqual(r2["pick"], "UNDER")
        self.assertFalse(r2.get("soft_opp"))
        import grader, inspect
        self.assertNotIn("x_opp", inspect.getsource(grader.Grader._v1_result))

    def test_soft_opp_regrades_only_upcoming_shadow_s(self):
        """Old-tag shadow_s on an upcoming prop is regraded once; started/settled and current-tag entries are untouched."""
        old = {"model": "shadow-scout-v2", "pick": "UNDER", "grade": "F"}
        base = {"book": "PrizePicks", "player": "a0", "team": "Alpha", "opponent": "Beta", "stat": "Kills",
                "start": "2026-10-20T18:00:00Z", "line": 30.5}
        now = datetime.datetime(2026, 10, 20, 12, tzinfo=datetime.timezone.utc)
        t0 = datetime.datetime(2026, 10, 20, 18, tzinfo=datetime.timezone.utc)
        e = dict(base, shadow_s=dict(old))
        shadow.apply(self.gr, e, now, t0)
        self.assertNotEqual(e["shadow_s"].get("model"), "shadow-scout-v2")
        cur = dict(e["shadow_s"]); mark = dict(cur, marker=1); e2 = dict(base, shadow_s=mark)
        shadow.apply(self.gr, e2, now, t0)
        self.assertEqual(e2["shadow_s"], mark)                       # already on the current tag: left alone
        e3 = dict(base, shadow_s=dict(old), result={"act": 33.0})    # settled: never regraded
        shadow.apply(self.gr, e3, now, t0)
        self.assertEqual(e3["shadow_s"], old)
        e4 = dict(base, shadow_s=dict(old))                          # started: apply() returns before touching it
        shadow.apply(self.gr, e4, t0, t0)
        self.assertEqual(e4["shadow_s"], old)

    def test_shadow_s_never_touches_lock(self):
        e = {"book": "PrizePicks", "player": "a0", "team": "Alpha", "opponent": "Beta", "stat": "Kills",
             "start": "2026-10-20T18:00:00Z", "line": 30.5,
             "lock": {"line": 30.5, "proj": 31.0, "grade": "C", "pick": "OVER", "model": "v1be"}}
        before = copy.deepcopy(e["lock"])
        now = datetime.datetime(2026, 10, 20, 12, tzinfo=datetime.timezone.utc)
        t0 = datetime.datetime(2026, 10, 20, 18, tzinfo=datetime.timezone.utc)
        shadow.apply(self.gr, e, now, t0)
        self.assertEqual(e["lock"], before)
        s = e.get("shadow_s")
        self.assertIsNotNone(s)
        if not s.get("skipped"):
            self.assertEqual(s["model"], "shadow-scout-v3-opp")
            self.assertIn(s["grade"], ("A+", "A", "B+", "B", "C+", "C", "D", "F"))
            self.assertTrue(s["steps"])
        first = copy.deepcopy(s)
        e["line"] = 40.5
        shadow.apply(self.gr, e, now, t0)              # second run: saved once, not overwritten
        self.assertEqual(e["shadow_s"], first)
        e2 = {k: v for k, v in e.items() if k != "shadow_s"}
        shadow.apply(self.gr, e2, t0 + datetime.timedelta(minutes=1), t0)   # started: nothing written
        self.assertNotIn("shadow_s", e2)


if __name__ == "__main__":
    unittest.main()
