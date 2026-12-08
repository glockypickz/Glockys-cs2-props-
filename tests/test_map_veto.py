"""map_veto.py, the bo3.gg listed-maps capture and the confirmed-maps reader. No network."""
import json, os, sys, tempfile, unittest
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import types
try:
    import aiohttp  # noqa: F401  (update_games imports it; the tests here make no requests)
except ImportError:
    sys.modules["aiohttp"] = types.ModuleType("aiohttp")
import map_veto
from map_veto import veto_steps, veto_row, sim, VetoModel


class FakeS:
    """Minimal ScoutData stand-in: team -> (maps, dates)."""
    def __init__(self, team=None, pool=None):
        self.team = team or {}
        self._p = pool or []

    def pool(self, D):
        return self._p

    def team_prior_maps(self, t, D):
        x = self.team.get(t)
        return [g for g in (x[0] if x else []) if g["date"] < D]


POOL = ["Ancient", "Anubis", "Dust2", "Inferno", "Mirage", "Nuke", "Train"]


class TestVeto(unittest.TestCase):
    def test_steps_bo3(self):
        st = veto_steps(7, 3)
        self.assertEqual([s[0] for s in st], ["ban", "ban", "pick", "pick", "ban", "ban", "left"])
        self.assertEqual(st[2], ("pick", 0, 1))
        self.assertEqual(st[3], ("pick", 1, 2))
        self.assertEqual(st[-1], ("left", None, 3))

    def test_steps_bo1_bo5(self):
        self.assertEqual([s[0] for s in veto_steps(7, 1)], ["ban"] * 6 + ["left"])
        self.assertEqual([s[0] for s in veto_steps(7, 5)], ["ban", "ban", "pick", "pick", "pick", "pick", "left"])

    def test_veto_row_decider_and_placeholder(self):
        m = {"id": "x", "startsAt": "2026-11-20T10:00:00Z", "team1Id": "a", "team1Name": "Alpha", "team2Id": "b", "team2Name": "Beta",
             "bestOf": 3, "vetoOrder": [
                 {"order": 1, "action": "ban", "teamId": "a", "mapName": "mirage"},
                 {"order": 2, "action": "ban", "teamId": "b", "mapName": "dust2"},
                 {"order": 3, "action": "pick", "teamId": "a", "mapName": "nuke", "mapNumber": 1},
                 {"order": 4, "action": "pick", "teamId": "b", "mapName": "inferno", "mapNumber": 2},
                 {"order": 5, "action": "pick", "teamId": None, "mapName": "ancient", "mapNumber": 3}]}
        r = veto_row(m, tn=lambda s: str(s).lower())
        self.assertEqual(r["steps"][2], ["pick", "alpha", "Nuke", 1])
        self.assertEqual(r["steps"][-1][0], "left")
        self.assertIsNone(veto_row({"vetoOrder": [{"action": "pick", "mapName": "Default"}]}, tn=str))

    def test_sim_sums_to_one(self):
        u = {m: 1.0 / 7 for m in POOL}
        out = sim(POOL, 3, (u, u), (u, u))
        for s in (1, 2, 3):
            self.assertAlmostEqual(sum(out[s].values()), 1.0, places=6)

    def test_real_picks_drive_map1(self):
        steps = lambda a, b: [["ban", b, "Mirage", None], ["ban", a, "Dust2", None], ["pick", b, "Nuke", 1],
                              ["pick", a, "Anubis", 2], ["ban", b, "Train", None], ["ban", a, "Inferno", None], ["left", None, "Ancient", 3]]
        V = [{"id": i, "date": "2026-11-%02d" % (10 + i), "t1": "a", "t2": "c%d" % i, "steps": steps("a", "c%d" % i)} for i in range(5)]
        V += [{"id": 10 + i, "date": "2026-11-%02d" % (10 + i), "t1": "b", "t2": "d%d" % i,
               "steps": [["ban", "d%d" % i, "Mirage", None], ["ban", "b", "Anubis", None], ["pick", "d%d" % i, "Train", 1],
                         ["pick", "b", "Nuke", 2], ["ban", "d%d" % i, "Dust2", None], ["ban", "b", "Inferno", None], ["left", None, "Ancient", 3]]}
              for i in range(5)]
        vm = VetoModel(FakeS(pool=POOL), V, tn=lambda s: s)
        self.assertEqual(vm.pool("2026-12-01"), sorted(POOL))
        pr = vm.predict("a", "b", "2026-12-01", 3, None)
        top12 = sorted(pr["w12"], key=lambda m: -pr["w12"][m])[:2]
        self.assertIn("Nuke", top12)   # both teams pick Nuke a lot
        self.assertAlmostEqual(sum(pr["slots"][1].values()), 1.0, places=6)
        # no data dated on or after the match day is used
        pr0 = vm.predict("a", "b", "2026-11-10", 3, None)
        self.assertEqual(pr0["src"], "pred")

    def test_confirmed_override(self):
        vm = VetoModel(FakeS(pool=POOL), [], tn=lambda s: s)
        pr = vm.predict("a", "b", "2026-12-01", 3, None, confirmed=["Nuke", "Mirage"])
        self.assertEqual(pr["slots"][1], {"Nuke": 1.0})
        self.assertEqual(pr["src"], "confirmed")

    def test_order_sets_first_banner(self):
        V = [{"id": 1, "date": "2026-11-20", "t1": "a", "t2": "b", "steps": [["pick", "a", "Nuke", 1], ["pick", "b", "Train", 2]]}]
        vm = VetoModel(FakeS(pool=POOL), V, tn=lambda s: s)
        p_a2 = vm.predict("a", "b", "2026-12-01", 3, None, order=("b", "a"))["slots"][1]
        p_a1 = vm.predict("a", "b", "2026-12-01", 3, None, order=("a", "b"))["slots"][1]
        self.assertGreater(p_a2["Nuke"], p_a1["Nuke"])   # team2 bans first (and picks Map 1) more often


class TestCapture(unittest.TestCase):
    def test_listed_maps(self):
        import update_games as U
        m = {"games": [{"number": 2, "map_name": "de_mirage"}, {"number": 1, "map_name": "de_nuke"}, {"number": 3, "map_name": None}]}
        self.assertEqual(U.listed_maps(m), ["Nuke", "Mirage"])
        self.assertEqual(U.listed_maps({"games": [{"number": 2, "map_name": "de_mirage"}]}), [])   # Map 1 unknown -> nothing

    def test_save_match_maps_first_seen(self):
        import datetime, update_games as U
        d = tempfile.mkdtemp()
        cwd = os.getcwd()
        os.chdir(d)
        try:
            t0 = datetime.datetime(2026, 12, 2, 4, 0, tzinfo=datetime.timezone.utc)
            g = {"id": 1, "team1": "A", "team2": "B", "start": "2026-12-02T04:00:00Z", "bo": 3, "maps": ["Inferno"]}
            U.save_match_maps([g], t0)
            g["maps"] = ["Inferno", "Mirage"]
            U.save_match_maps([g], t0 + datetime.timedelta(minutes=10))
            r = json.load(open("match_maps.json"))["matches"][0]
            self.assertEqual(r["maps"], ["Inferno", "Mirage"])
            self.assertEqual(r["seen"][0], "2026-12-02T04:00:00+00:00")
            self.assertEqual(r["seen"][1], "2026-12-02T04:10:00+00:00")
        finally:
            os.chdir(cwd)

    def test_default_is_placeholder(self):
        import cito_update
        self.assertIsNone(cito_update._canon_map("Default"))
        self.assertEqual(cito_update.confirmed_maps_of({"maps": [{"mapNumber": 1, "mapName": "Default"}]}), [])


class TestGraderReads(unittest.TestCase):
    def test_confirmed_maps_from_match_maps_file(self):
        from grader import Grader
        d = tempfile.mkdtemp()
        cwd = os.getcwd()
        os.chdir(d)
        try:
            json.dump({"matches": [{"t1": "Alpha", "t2": "Beta", "start": "2026-12-02T04:00:00Z", "maps": ["Nuke", "Mirage"]}]},
                      open("match_maps.json", "w"))
            gr = Grader([], {}, strength={})
            self.assertEqual(gr.confirmed_maps("Beta", "Alpha", "2026-12-02"), ["Nuke", "Mirage"])
            gr2 = Grader([], {}, strength={})
            gr2.use_confirmed = False
            self.assertEqual(gr2.confirmed_maps("Beta", "Alpha", "2026-12-02"), [])
        finally:
            os.chdir(cwd)

    def test_veto_v2_off_by_default(self):
        from grader import PARAMS
        self.assertEqual(PARAMS.get("veto_v2"), 0)


if __name__ == "__main__":
    unittest.main()
