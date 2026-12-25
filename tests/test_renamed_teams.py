"""A renamed team is one team; a player on two different teams at once stays separate. Synthetic data only."""
import json, os, subprocess, sys, unittest
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from grader import Grader, join_renamed, teq

def rows(day, mid, k): return [{"date": day, "mid": mid, "n": n, "map": "Mirage", "opp": "X", "kills": k, "hs": 7, "rd": 22, "rw": 12} for n in (1, 2)]
P = [{"name": "Synyx", "team": "UPGRADE", "logs": rows("2026-10-15", 1, 10) + rows("2026-10-16", 2, 10) + rows("2026-10-17", 3, 10)},
     {"name": "synyx", "team": "LUNTIKI", "logs": rows("2026-12-20", 5, 20) + rows("2026-12-01", 4, 20)},
     {"name": "Synyx", "team": "ex-UPGRADE", "logs": rows("2026-11-11", 9, 15) + rows("2026-12-01", 4, 20)},
     {"name": "fnk", "team": "Nexus", "logs": rows("2026-12-01", 6, 14)}, {"name": "fnk", "team": "Romania", "logs": rows("2026-12-02", 7, 25)}]

class Renamed(unittest.TestCase):
    def test_names_are_linked(self):
        for a, b in (("ex-UPGRADE", "LUNTIKI"), ("UPGRADE", "LUNTIKI"), ("Y27", "Young27"), ("Wept Xyloid Melancholy", "WXM")): self.assertTrue(teq(a, b), (a, b))
        for a, b in (("Y27", "SAW Youngsters"), ("Nexus", "Romania"), ("Y27", "Young TigeRES")): self.assertFalse(teq(a, b))

    def test_newest_games_count_and_nothing_counts_twice(self):
        g = Grader(join_renamed(P), ranks={}); p = g.find("synyx", "ex-UPGRADE")
        self.assertEqual([c["date"] for c in g.series(p)], ["2026-12-20", "2026-12-01", "2026-11-11", "2026-10-17", "2026-10-16", "2026-10-15"])
        self.assertEqual(p["team"], "LUNTIKI"); self.assertEqual(len(P[1]["logs"]), 4)

    def test_player_on_two_teams_stays_separate(self):
        g = Grader(join_renamed(P), ranks={})
        self.assertEqual([len(g.series(g.find("fnk", t))) for t in ("Nexus", "Romania")], [1, 1])

    def test_site_joins_the_same_way(self):
        root = os.path.join(os.path.dirname(__file__), "..")
        got = json.loads(subprocess.check_output(["node", "-e", "process.stdout.write(JSON.stringify(require('./model.js').joinRenamed(%s)))" % json.dumps(P)], cwd=root))
        self.assertEqual(got, join_renamed(P))

if __name__ == "__main__": unittest.main()
