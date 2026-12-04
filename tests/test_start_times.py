"""A book's wrong start time is corrected from bo3.gg (games.json) when it clearly is the same match; locks, results and
the MOVE_HOURS dedupe stay as they were. Synthetic data only (the real games.json changes every few minutes)."""
import copy, datetime, json, os, shutil, sys, tempfile, unittest

ROOT = os.path.join(os.path.dirname(__file__), "..")
sys.path.insert(0, ROOT)
import fetch_lines as fl

UTC = datetime.timezone.utc
NOW = datetime.datetime(2026, 12, 4, 12, 0, tzinfo=UTC)


def game(t1, t2, start, status="upcoming", gid=1):
    return {"id": gid, "start": start, "team1": t1, "team2": t2, "status": status, "bo": 3}


GAMES = [game("Aurora", "100 Thieves", "2026-12-04T13:00:00.000+00:00", "live", 11),
         game("FURIA", "1win", "2026-12-04T14:20:00.000+00:00", gid=12)]


def line(team="Aurora Gaming", opp="100 Thieves", start="2026-12-04T11:30:00Z", player="Jimppahat"):
    return {"player": player, "team": team, "opponent": opp, "stat": "Kills", "period": "Maps 1-2", "line": 20.5, "odds": -120,
            "starts_at": start, "book": "PrizePicks", "deeplink": "", "image": ""}


def entry(start="2026-12-04T11:30:00Z", lock_at=None, result=None, team="Aurora Gaming", opp="100 Thieves", player="Jimppahat"):
    e = {"book": "PrizePicks", "player": player, "team": team, "opponent": opp, "stat": "Kills", "period": "Maps 1-2",
         "start": start, "line": 20.5, "first_line": 20.5}
    if lock_at:
        e["lock"] = {"line": 20.5, "proj": 21.0, "grade": "B", "pick": "OVER", "at": lock_at, "model": "v1f", "rg": "h2h-2"}
    if result:
        e["result"] = result
    return e


class RealStart(unittest.TestCase):
    def test_wrong_early_start_is_replaced_by_the_bo3_start(self):
        got = fl.real_start("Aurora Gaming", "100 Thieves", "2026-12-04T11:30:00Z", GAMES)
        self.assertEqual(got, datetime.datetime(2026, 12, 4, 13, 0, tzinfo=UTC))

    def test_team_order_does_not_matter_and_names_use_the_site_aliases(self):
        got = fl.real_start("1win", "FURIA", "2026-12-04T11:30:00.000Z", GAMES)
        self.assertEqual(got, datetime.datetime(2026, 12, 4, 14, 20, tzinfo=UTC))

    def test_same_time_written_differently_is_left_alone(self):
        self.assertIsNone(fl.real_start("Aurora", "100 Thieves", "2026-12-04T13:00:00Z", GAMES))
        self.assertIsNone(fl.real_start("Aurora", "100 Thieves", "2026-12-04T13:03:00Z", GAMES))   # under 5 minutes

    def test_not_the_same_match_is_left_alone(self):
        self.assertIsNone(fl.real_start("Aurora", "NIP", "2026-12-04T11:30:00Z", GAMES))             # other opponent
        self.assertIsNone(fl.real_start("Aurora", "100 Thieves", "2026-12-06T11:30:00Z", GAMES))     # days apart
        self.assertIsNone(fl.real_start("Aurora", "100 Thieves", "2026-12-04T00:30:00Z", GAMES))     # more than MOVE_HOURS apart
        self.assertIsNone(fl.real_start("", "100 Thieves", "2026-12-04T11:30:00Z", GAMES))
        self.assertIsNone(fl.real_start("Aurora", "100 Thieves", "", GAMES))

    def test_two_different_games_for_the_same_teams_is_not_guessed(self):
        two = GAMES + [game("Aurora", "100 Thieves", "2026-12-04T19:00:00.000+00:00", gid=13)]
        self.assertIsNone(fl.real_start("Aurora", "100 Thieves", "2026-12-04T11:30:00Z", two))

    def test_the_move_window_is_the_same_as_the_dedupe_window(self):
        self.assertEqual(fl.MOVE_HOURS, 12)


class CorrectStarts(unittest.TestCase):
    def test_fresh_line_gets_the_bo3_start(self):
        ls = [line(), line(team="Elsewhere", opp="Other")]
        self.assertEqual(fl.correct_starts(ls, GAMES, []), 1)
        self.assertEqual(ls[0]["starts_at"], "2026-12-04T13:00:00Z")
        self.assertEqual(ls[1]["starts_at"], "2026-12-04T11:30:00Z")

    def test_a_line_is_not_moved_earlier_than_its_own_lock(self):
        # the book says 15:00Z, bo3.gg says 14:20Z, but our grade was locked at 14:40Z: moving the start would put the lock after the start
        l = line(team="FURIA", opp="1win", start="2026-12-04T15:00:00Z")
        h = [entry(start="2026-12-04T15:00:00Z", lock_at="2026-12-04T14:40:00+00:00", team="FURIA", opp="1win")]
        self.assertEqual(fl.correct_starts([l], GAMES, h), 0)
        self.assertEqual(l["starts_at"], "2026-12-04T15:00:00Z")
        # a lock made before the real start does not stop it
        h = [entry(start="2026-12-04T15:00:00Z", lock_at="2026-12-04T13:00:00+00:00", team="FURIA", opp="1win")]
        self.assertEqual(fl.correct_starts([l], GAMES, h), 1)
        self.assertEqual(l["starts_at"], "2026-12-04T14:20:00Z")


class RepairHistory(unittest.TestCase):
    def test_locked_entry_moves_later_and_its_lock_is_untouched(self):
        e = entry(lock_at="2026-12-04T10:00:00+00:00")
        lock = copy.deepcopy(e["lock"])
        self.assertEqual(fl.repair_history_starts([e], GAMES, NOW), 1)
        self.assertEqual(e["start"], "2026-12-04T13:00:00Z")
        self.assertEqual(e["lock"], lock)

    def test_unlocked_entry_is_corrected_too(self):
        e = entry()
        self.assertEqual(fl.repair_history_starts([e], GAMES, NOW), 1)
        self.assertEqual(e["start"], "2026-12-04T13:00:00Z")

    def test_settled_entries_are_never_touched(self):
        for res in ({"act": 22.0, "outcome": "hit", "close_vs": "over"}, {"void": "not played", "outcome": "void"}):
            e = entry(lock_at="2026-12-04T10:00:00+00:00", result=res)
            before = copy.deepcopy(e)
            self.assertEqual(fl.repair_history_starts([e], GAMES, NOW), 0)
            self.assertEqual(e, before)

    def test_a_lock_saved_after_the_new_start_blocks_the_move(self):
        e = entry(start="2026-12-04T16:00:00Z", lock_at="2026-12-04T15:00:00+00:00", team="FURIA", opp="1win")
        before = copy.deepcopy(e)
        self.assertEqual(fl.repair_history_starts([e], GAMES, NOW), 0)   # real start 14:20Z is before the lock at 15:00Z
        self.assertEqual(e, before)

    def test_a_locked_entry_is_not_moved_to_another_day(self):
        g = [game("Aurora", "100 Thieves", "2026-12-05T00:30:00.000+00:00")]
        e = entry(start="2026-12-04T23:00:00Z", lock_at="2026-12-04T10:00:00+00:00")
        self.assertEqual(fl.repair_history_starts([e], g, NOW), 0)
        self.assertEqual(e["start"], "2026-12-04T23:00:00Z")

    def test_a_move_onto_another_entry_is_skipped_so_nothing_is_lost(self):
        a, b = entry(), entry(start="2026-12-04T13:00:00.000Z")
        self.assertEqual(fl.repair_history_starts([a, b], GAMES, NOW), 0)
        self.assertEqual((a["start"], b["start"]), ("2026-12-04T11:30:00Z", "2026-12-04T13:00:00.000Z"))

    def test_old_and_far_future_entries_are_left_alone(self):
        e = entry(start="2026-11-20T11:30:00Z")
        self.assertEqual(fl.repair_history_starts([e], GAMES, NOW), 0)

    def test_running_it_twice_changes_nothing_more(self):
        e = entry()
        fl.repair_history_starts([e], GAMES, NOW)
        self.assertEqual(fl.repair_history_starts([e], GAMES, NOW), 0)


def payload(start, team="Aurora Gaming", opp="100 Thieves"):
    return {"available": True, "has_more": False, "fetched_at": "2026-12-04T11:55:00+00:00",
            "groups": [{"player_name": "Jimppahat", "team": team, "opponent": opp, "start_time": start,
                        "dfs": [{"direction": "over", "line": 20.5, "odds": -120, "book_name": "PrizePicks", "is_alt_line": False,
                                 "stat_type": "CS2_KILLS_MAPS_1_2", "deeplink": "", "links": {}}]}]}


class MainFlow(unittest.TestCase):
    def setUp(self):
        self.td = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.td)
        self.lines = os.path.join(self.td, "lines.json")
        self.games = os.path.join(self.td, "games.json")
        self.hist = os.path.join(self.td, "lines_history.json")
        json.dump({"games": GAMES}, open(self.games, "w"))
        for name in ("GAMES_FILE", "HISTORY_FILE"):
            self.addCleanup(setattr, fl, name, getattr(fl, name))
        fl.GAMES_FILE, fl.HISTORY_FILE = self.games, self.hist
        # hermetic: never call Cito (the box has a key in its environment) and never write the repo's pregame.json
        self.addCleanup(os.environ.__setitem__, "CITO_API_KEY", os.environ.get("CITO_API_KEY", "")) if "CITO_API_KEY" in os.environ else None
        os.environ.pop("CITO_API_KEY", None)
        self.addCleanup(setattr, fl, "PREGAME_FILE", fl.PREGAME_FILE)
        fl.PREGAME_FILE = os.path.join(self.td, "pregame.json")
        self.addCleanup(setattr, fl, "KEY", fl.KEY)
        fl.KEY = "test-key"

    def run_main(self, start, history=False):
        def fake(path, params):
            if params.get("market") == "CS2_KILLS_MAPS_1_2" and params["book"] == "prizepicks":
                return payload(start)
            return {"available": True, "groups": [], "has_more": False}
        fl.main(lines_path=self.lines, history=history, fetch_fn=fake, now=NOW)
        return json.load(open(self.lines, encoding="utf-8"))

    def test_a_line_the_book_dated_too_early_stays_on_the_board_until_the_real_start(self):
        # book: 11:30Z, now 12:00Z, real start 13:00Z. Before this change the line was dropped as "already started".
        data = self.run_main("2026-12-04T11:30:00Z")
        self.assertEqual(data["status"], "ok")
        self.assertEqual([l["starts_at"] for l in data["lines"]], ["2026-12-04T13:00:00Z"])

    def test_a_line_whose_real_start_has_passed_is_still_dropped(self):
        json.dump({"games": [game("Aurora", "100 Thieves", "2026-12-04T11:40:00.000+00:00")]}, open(self.games, "w"))
        data = self.run_main("2026-12-04T15:00:00Z")   # book says later, bo3.gg says it already started
        self.assertEqual(data["lines"], [])

    def test_no_games_file_changes_nothing(self):
        os.remove(self.games)
        data = self.run_main("2026-12-04T15:00:00Z")
        self.assertEqual([l["starts_at"] for l in data["lines"]], ["2026-12-04T15:00:00Z"])

    def test_history_entry_moves_to_the_corrected_start_and_keeps_its_lock(self):
        e = entry(lock_at="2026-12-04T10:00:00+00:00")
        e["last_seen"] = "2026-12-04T10:00:00+00:00"
        json.dump({"updated": "2026-12-04T10:00:00+00:00", "entries": [e]}, open(self.hist, "w"))
        lock = copy.deepcopy(e["lock"])
        self.run_main("2026-12-04T11:30:00Z", history=True)
        out = json.load(open(self.hist, encoding="utf-8"))["entries"]
        mine = [x for x in out if x["player"] == "Jimppahat" and x["stat"] == "Kills"]
        self.assertEqual(len(mine), 1)               # moved, not duplicated
        self.assertEqual(mine[0]["start"], "2026-12-04T13:00:00Z")
        got = {k: v for k, v in mine[0]["lock"].items() if k != "mo"}   # "mo" (match odds) is the existing add-if-missing step
        self.assertEqual(got, lock)                  # grade, pick, line, projection, time of lock: unchanged


if __name__ == "__main__":
    unittest.main()
