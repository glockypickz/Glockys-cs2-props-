"""Players with too few series get older ones from Cito (often with another team). Synthetic data only."""
import datetime, json, os, subprocess, sys, tempfile, time, unittest
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import cito_api, cito_players
from grader import Grader, merge_cito

def maps(day, mid, opp="X", k=15, n0=1):
    return [{"date": day, "mid": mid, "n": n, "map": "Mirage", "opp": opp, "kills": k, "hs": 7, "d": 12, "a": 2, "adr": 75, "rd": 24, "rw": 13} for n in (1, 2)]

class History(unittest.TestCase):
    def merged(self, players, extra):
        with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as f: json.dump({"players": extra}, f)
        try: return merge_cito(players, f.name)[0]
        finally: os.unlink(f.name)

    def test_thin_player_gets_only_older_series_and_the_team_is_untouched(self):
        thin = {"name": "Al", "team": "New", "logs": maps("2026-12-20", 9) + maps("2026-12-10", 8)}
        extra = [{"name": "Al", "team": "New", "logs": maps("2026-12-20", -9), "old": maps("2026-11-01", -5, k=30) + maps("2026-10-01", -4, k=30)}]
        out = self.merged([thin], extra); g = Grader(out, ranks={})
        self.assertEqual([c["date"] for c in g.series(out[0])], ["2026-12-20", "2026-12-10", "2026-11-01", "2026-10-01"])
        self.assertEqual(len(g.series(out[0], "Map 1")), 4)
        self.assertEqual(len(g.team_mids["new"]), 2); self.assertNotIn("old", thin)

    def test_a_series_with_one_map_saved_does_not_count(self):
        p = {"name": "Al", "team": "New", "logs": maps("2026-12-20", 9) + maps("2026-12-10", 8) + maps("2026-12-05", 7)[:1]}
        extra = [{"name": "Al", "team": "New", "logs": maps("2026-11-01", -5)}]; g = Grader(self.merged([p], extra), ranks={})
        self.assertEqual(len(g.series(g.players[0])), 3)

    def test_player_with_enough_series_is_not_changed(self):
        p = {"name": "Al", "team": "New", "logs": maps("2026-12-20", 9) + maps("2026-12-10", 8) + maps("2026-12-05", 7)}
        self.assertIs(self.merged([p], [{"name": "Al", "team": "New", "logs": [], "old": maps("2026-11-01", -5)}])[0], p)

    def test_site_merges_the_same_way(self):
        root = os.path.join(os.path.dirname(__file__), "..")
        js = open(os.path.join(root, "app.js"), encoding="utf-8").read(); fn = js[js.index("function mergeCito"):js.index("function find(name,team)")]
        players = [{"name": "Al", "team": "New", "logs": maps("2026-12-20", 9)}]; extra = [{"name": "Al", "team": "New", "logs": maps("2026-12-19", -8), "old": maps("2026-11-01", -5)}, {"name": "Bo", "team": "New", "logs": [], "old": maps("2026-11-02", -6)}]
        code = "var GPModel=require('./model.js'),teq=GPModel.teq,ALIASES={},canon=function(s){return String(s).toLowerCase()};function nlogs(p){return (p.logs||[]).length}" + fn + ";process.stdout.write(JSON.stringify(mergeCito(%s,{players:%s})))" % (json.dumps(players), json.dumps(extra))
        got = json.loads(subprocess.check_output(["node", "-e", code], cwd=root)); self.assertEqual(got, self.merged(players, extra))

    def test_lookup_needs_the_same_name_and_team_and_limits_old_matches(self):
        calls, now = [], datetime.datetime(2026, 12, 24)
        rows = [{"matchId": "cs2-match-%d" % (100 + i), "startsAt": (now - datetime.timedelta(days=20 * i + 1)).isoformat(), "teamName": "Young27" if i < 2 else "Before", "playerName": "Al"} for i in range(15)]
        def get(path, params=None):
            calls.append(path)
            if "autocomplete" in path: return {"data": [{"type": "player", "name": params["q"], "slug": params["q"].lower()}]}
            return {"data": {"rows": rows if "/al/" in path else [dict(rows[0], teamName="Someone Else")]}}
        old_get, old_logs = cito_api.get, cito_players.cito_logs
        cito_api.get = get; cito_players.cito_logs = lambda mid, dt: [{"name": "Al", "team": "Young27" if int(mid[-3:]) < 102 else "Before", "log": dict(l, mid="c" + mid[-3:])} for l in maps(dt, 0)]
        try:
            store = {"players": []}; cito_players.fill_history(store, [("Al", "Y27"), ("Bo", "Y27")], [], now, time.time()); n = len(calls)
            cito_players.fill_history(store, [("Al", "Y27"), ("Bo", "Y27")], [], now, time.time())
        finally: cito_api.get, cito_players.cito_logs = old_get, old_logs
        self.assertEqual(len(calls), n)   # not asked again the same week
        self.assertEqual([p["name"] for p in store["players"]], ["Al"]); p = store["players"][0]
        self.assertEqual((len(p["logs"]), len({l["mid"] for l in p["old"]})), (4, 3))   # 5 recent series, so no match past 90 days is read

if __name__ == "__main__": unittest.main()
