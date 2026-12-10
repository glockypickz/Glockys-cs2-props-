"""Player lookup with bo3.gg nickname tags, book team names and team moves (grader.Grader.find; app.js find is the same)."""
import os, sys, unittest
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
from grader import Grader, tn


def pl(name, team, n=30):
    return {"name": name, "team": team, "logs": [{"date": "2026-11-%02d" % (1 + i % 28), "mid": i, "n": 1, "kills": 15, "hs": 7, "rd": 22, "rw": 12, "opp": "X"} for i in range(n)]}


class NameTags(unittest.TestCase):
    def setUp(self):
        self.G = Grader([pl("GL `iM-", "Natus Vincere"), pl("SG-fame-", "1w Team"), pl("LODIS|Qlocuu", "Betclic"), pl("PTDemho", "Betclic"),
                         pl("TRAVIS", "SPARTA"), pl("koala", "Other Team"), pl("koala", "Third Team"), pl("im", "Other Team", 3)], {})

    def test_tags(self):
        self.assertEqual(self.G.find("iM", "Natus Vincere")["name"], "GL `iM-")
        self.assertEqual(self.G.find("fame", "1win")["name"], "SG-fame-")
        self.assertEqual(self.G.find("Qlocuu", "Betclic Apogee Esports")["name"], "LODIS|Qlocuu")
        self.assertEqual(self.G.find("Demho", "Betclic Apogee Esports")["name"], "PTDemho")

    def test_team_aliases(self):
        self.assertEqual(tn("1win"), tn("1w Team"))
        self.assertEqual(tn("Betclic Apogee Esports"), tn("Betclic"))

    def test_moved_team_only_when_unique(self):
        self.assertEqual(self.G.find("TRAVIS", "Butterfly")["team"], "SPARTA")
        self.assertIsNone(self.G.find("koala", "Butterfly"))   # two players with that name: no guess
        self.assertIsNone(self.G.find("Nobody", "Butterfly"))


if __name__ == "__main__":
    unittest.main()
