"""Names on the lines (PrizePicks / Underdog) vs names in the stats (bo3.gg / Cito): accents, look-alike symbols, region tags
and the explicit alias tables, in settlement (settle.py) and on the site (model.js / app.js). Synthetic data only."""
import copy, datetime, json, os, re, subprocess, sys, unittest

ROOT = os.path.join(os.path.dirname(__file__), "..")
sys.path.insert(0, ROOT)
import grader
from grader import Grader, fold, fcanon, teq, tn, names_match, ALIASES, TEAM_ALIASES
import settle

LOGS = [{"date": "2026-11-%02d" % (d + 1), "mid": 300 + d, "n": 1, "map": "Mirage", "opp": "X", "kills": 14, "hs": 7,
         "d": 12, "a": 2, "adr": 75, "rd": 24} for d in range(8)]
MATCH = [{"date": "2026-12-04", "mid": 900, "n": n, "map": "Mirage", "opp": "Ground Zero", "kills": 11 + n, "hs": 5, "d": 10, "a": 2,
          "adr": 70, "rd": 24} for n in (1, 2)]


def P(name, team, extra=()):
    return {"name": name, "team": team, "logs": list(LOGS) + list(extra)}


class Folding(unittest.TestCase):
    def test_fold(self):
        self.assertEqual(fold("Honv\u00e9d"), "honved")
        self.assertEqual(fold("De$tiNy"), "destiny")
        self.assertEqual(fold("JO\u2020A"), "jota")
        self.assertEqual(fold("\u00d8ster"), "oster")

    def test_the_decorated_stats_name_equals_the_plain_lines_name(self):
        self.assertEqual(fcanon("\u2605 \u2473 De$tiNy"), fcanon("deStiny"))
        self.assertEqual(fcanon("\u2605 \u2473 JO\u2020A"), fcanon("JOTA"))
        self.assertNotEqual(fcanon("destiny"), fcanon("destin"))

    def test_the_old_keys_are_unchanged(self):
        # norm / canon / tn are saved in files (players_cito.json, team_strength.json): they must keep giving the same keys
        self.assertEqual(grader.norm("Honv\u00e9d"), "honvd")
        self.assertEqual(grader.canon("De$tiNy"), "detiny")
        self.assertEqual(tn("Honv\u00e9d"), "honvd")
        self.assertEqual(tn("Ground Zero.AU"), "groundzeroau")


class Teams(unittest.TestCase):
    def test_region_tag_and_accents(self):
        self.assertTrue(teq("Ground Zero.AU", "Ground Zero"))
        self.assertTrue(teq("Ground Zero", "Ground Zero.AU"))
        self.assertTrue(teq("Honv\u00e9d", "Honved"))
        self.assertTrue(teq("FC Famalic\u00e3o Esports", "Famalic\u00e3o"))
        self.assertTrue(teq("FC Famalicao Esports", "Famalic\u00e3o"))

    def test_two_different_region_tags_are_two_teams(self):
        self.assertFalse(teq("Ground Zero.AU", "Ground Zero.EU"))

    def test_new_team_aliases(self):
        self.assertTrue(teq("Betclic Apogee Esports", "Betclic"))
        self.assertTrue(teq("ex-INOX Division", "ex-INOX"))
        self.assertFalse(teq("INOX Division", "ex-INOX"))

    def test_different_teams_stay_different(self):
        for a, b in (("Aurora", "Aurora Young"), ("Spirit", "Spirit Academy"), ("MOUZ", "MOUZ NXT"), ("", "Ground Zero"), ("", "")):
            self.assertFalse(teq(a, b), (a, b))

    def test_old_aliases_still_work(self):
        self.assertTrue(teq("BET-M 33", "33"))
        self.assertTrue(teq("DENDELE CS", "DENDELE"))
        self.assertTrue(teq("Honved", "Honv\u00e9d"))


class Players(unittest.TestCase):
    def setUp(self):
        self.g = Grader([P("\u2605 \u2473 De$tiNy", "Galorys"), P("destiny", "Other Team"), P("\u2605 \u2473 JO\u2020A", "MEIA NOITE"),
                         P("\u2605 \u2473 abz", "ShindeN"), P("Jimppahat", "Aurora"), P("Jimppahat", "Another Team"),
                         P("iM", "Natus Vincere")])

    def test_symbols_and_accents(self):
        self.assertEqual(self.g.find("deStiny", "Galorys")["name"], "\u2605 \u2473 De$tiNy")
        self.assertEqual(self.g.find("destiny", "Galorys")["name"], "\u2605 \u2473 De$tiNy")
        self.assertEqual(self.g.find("JOTA", "MEIA NOITE")["name"], "\u2605 \u2473 JO\u2020A")

    def test_it_never_crosses_teams(self):
        self.assertEqual(self.g.find("destiny", "Other Team")["team"], "Other Team")
        self.assertIsNone(self.g.find("JOTA", "Galorys"))
        self.assertIsNone(self.g.find("deStiny", "ShindeN"))

    def test_explicit_aliases(self):
        self.assertEqual(ALIASES["Jimpphat"], "Jimppahat")
        self.assertEqual(self.g.find("Jimpphat", "Aurora Gaming")["team"], "Aurora")
        self.assertEqual(self.g.find("jimpphat", "Aurora Gaming")["team"], "Aurora")        # case does not matter
        self.assertEqual(self.g.find("abizz", "ShindeN")["name"], "\u2605 \u2473 abz")
        self.assertIsNone(self.g.find("abizz", "Galorys"))                                    # alias only on the right team

    def test_unrelated_names_do_not_match(self):
        self.assertIsNone(self.g.find("Jimpphatt", "Aurora"))
        self.assertIsNone(self.g.find("im2", "Natus Vincere"))

    def test_names_match_helper(self):
        self.assertTrue(names_match("deStiny", "\u2605 \u2473 De$tiNy"))
        self.assertTrue(names_match("abizz", "abz"))
        self.assertFalse(names_match("abizz", "abc"))


NOW = datetime.datetime(2026, 12, 4, 20, 0, tzinfo=datetime.timezone.utc)


def line_entry(player, team, opp, locked):
    e = {"book": "PrizePicks", "player": player, "team": team, "opponent": opp, "stat": "Kills", "period": "Maps 1-2",
         "start": "2026-12-04T09:00:00Z", "line": 20.5}
    if locked:
        e["lock"] = {"line": 20.5, "proj": 21.0, "grade": "B", "pick": "OVER", "at": "2026-12-04T08:00:00+00:00", "model": "v1f", "rg": "h2h-2"}
    return e


class Settlement(unittest.TestCase):
    def setUp(self):
        settle.reset_lookups()
        settle.set_formats([])
        self.addCleanup(settle.reset_lookups)
        self.g = Grader([P("Kras", "KZG", MATCH), P("\u2605 \u2473 De$tiNy", "Galorys", [dict(m, opp="Isurus", mid=901) for m in MATCH])])

    def test_ground_zero_au_line_settles(self):
        e = line_entry("Kras", "KZG", "Ground Zero.AU", True)
        lock = copy.deepcopy(e["lock"])
        self.assertTrue(settle.settle_entry(self.g, e, NOW))
        self.assertEqual(e["result"]["act"], 12 + 13)
        self.assertEqual(e["result"]["outcome"], "hit")          # 25 > 20.5, pick OVER
        self.assertEqual(e["lock"], lock)                         # locked grade untouched

    def test_decorated_name_settles_and_unlocked_gets_a_result_without_a_lock(self):
        e = line_entry("deStiny", "Galorys", "Isurus", False)
        self.assertTrue(settle.settle_entry(self.g, e, NOW))
        self.assertEqual(e["result"]["act"], 25)
        self.assertNotIn("lock", e)

    def test_a_settled_result_is_not_rewritten(self):
        e = line_entry("Kras", "KZG", "Ground Zero.AU", True)
        settle.settle_entry(self.g, e, NOW)
        before = copy.deepcopy(e)
        self.assertFalse(settle.settle_entry(self.g, e, NOW + datetime.timedelta(hours=5)))
        self.assertEqual(e, before)

    def test_cito_index_rows_use_the_same_rules(self):
        settle._CITO = [{"id": "m1", "date": "2026-12-04", "t1": "Galorys", "t2": "Isurus", "bo": 3,
                         "maps": [{"n": n, "status": "completed", "forfeit": False,
                                   "players": [["De$tiNy", "Galorys", 10 + n, 4], ["x", "Isurus", 9, 3]]} for n in (1, 2)]}]
        e = line_entry("deStiny", "Galorys", "Isurus", True)
        got = settle.cito_result(e)
        self.assertIsNotNone(got)
        self.assertEqual(got[1], 11 + 12)


NODE = r"""
const M = require(process.argv[1]);
const v = JSON.parse(process.argv[2]);
process.stdout.write(JSON.stringify({fold: v.names.map(M.fold), fcanon: v.names.map(M.fcanon), teq: v.pairs.map(p => M.teq(p[0], p[1]))}));
"""


class SiteAgrees(unittest.TestCase):
    NAMES = ["Honv\u00e9d", "De$tiNy", "\u2605 \u2473 JO\u2020A", "\u00d8ster", "Stra\u00dfe", "koaLx", "Fa\u00e7a", "\u0141ukasz", "a1b2", "S1MPLE", "m0NESY"]
    PAIRS = [["Ground Zero.AU", "Ground Zero"], ["Ground Zero.AU", "Ground Zero.EU"], ["Honv\u00e9d", "Honved"], ["FC Famalicao Esports", "Famalic\u00e3o"],
             ["Betclic Apogee Esports", "Betclic"], ["ex-INOX Division", "ex-INOX"], ["INOX Division", "ex-INOX"], ["BET-M 33", "33"],
             ["DENDELE CS", "DENDELE"], ["MOUZ", "MOUZ NXT"], ["", ""], ["Aurora Gaming", "Aurora"], ["Team Spirit", "Spirit"], ["G2.gg", "G2"]]

    def test_model_js_gives_the_same_answers_as_grader_py(self):
        out = subprocess.run(["node", "-e", NODE, os.path.join(ROOT, "model.js"), json.dumps({"names": self.NAMES, "pairs": self.PAIRS})],
                             capture_output=True, text=True, check=True).stdout
        js = json.loads(out)
        self.assertEqual(js["fold"], [fold(n) for n in self.NAMES])
        self.assertEqual(js["fcanon"], [fcanon(n) for n in self.NAMES])
        self.assertEqual(js["teq"], [teq(a, b) for a, b in self.PAIRS])

    def test_alias_tables_match_on_the_site(self):
        app = open(os.path.join(ROOT, "app.js"), encoding="utf-8").read()
        self.assertEqual(json.loads(re.search(r"var ALIASES=(\{[^}]*\});", app).group(1)), ALIASES)
        asks = open(os.path.join(ROOT, "ask_lookup.js"), encoding="utf-8").read()
        self.assertEqual(json.loads(re.search(r"export const ALIASES = (\{[^}]*\});", asks).group(1)), ALIASES)
        model = open(os.path.join(ROOT, "model.js"), encoding="utf-8").read()
        self.assertEqual(json.loads(re.search(r"var TEAM_ALIASES=(\{[^}]*\});", model).group(1)), TEAM_ALIASES)


if __name__ == "__main__":
    unittest.main()
