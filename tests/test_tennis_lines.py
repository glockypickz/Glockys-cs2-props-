import datetime, json, os, re, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
import tennis_lines as T
UTC = datetime.timezone.utc
T0 = datetime.datetime(2027, 1, 5, 9, tzinfo=UTC)
START = "2027-01-05T20:00:00Z"


def prop(**k):
    return dict({"player_name": "Ana Lopéz", "player_id": "wta_1", "market": "aces", "line": 3.5, "match_id": "", "opponent_name": "B Two", "scheduled_at": START}, **k)


def match(**k):
    return dict({"id": "m1", "match_date": "2027-01-05", "surface": "Hard", "best_of": 3, "outcome": "COMPLETED",
                 "player1": {"id": "wta_2", "name": "B Two"}, "player2": {"id": "wta_1", "name": "Ana Lopez"},
                 "sets": [{"player1_games": 6, "player2_games": 7}, {"player1_games": 6, "player2_games": 3}, {"player1_games": 2, "player2_games": 6}],
                 "stats": {"player1": {"aces": 9}, "player2": {"aces": 4, "double_faults": 0, "break_points_converted": 3}}}, **k)


def fake(props=(), matches=(), fail=()):
    def get(path, params=None, tries=1):
        if path.endswith("/props"):
            if params["provider"] in fail:
                raise RuntimeError("down")
            return {"data": {"props": list(props) if params["provider"] == "underdog" else []}, "meta": {}}
        if path.endswith("/search"):
            return {"items": [{"id": "wta_1", "full_name": "Ana Lopez"}]}
        return {"items": list(matches)}
    return get


def saved():
    return json.load(open("tennis_data/2027-01.json"))


def test_save_move_settle(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    h = lambda n: T0 + datetime.timedelta(hours=n)
    assert T.main(fake([prop()]), T0) == 0
    T.main(fake([prop()]), h(3))
    T.main(fake([prop(line=4.5)]), h(6))
    T.main(fake([prop(line=9.5)]), h(12))                      # in play: ignored
    e, = saved()
    assert [l[1] for l in e["lines"]] == [[3.5], [4.5]] and "result" not in e
    T.main(fake(matches=[match()]), h(15))
    e, = saved()
    assert e["result"]["status"] == "final" and e["result"]["act"] == 4
    assert sorted(os.listdir(tmp_path)) == ["tennis_data"]     # nothing written anywhere else


def test_every_stat():
    want = {"aces": 4, "double_faults": 0, "break_points_won": 3, "games_won": 16, "total_games": 30, "sets_played": 3, "sets_won": 2,
            "set_1_games_won": 7, "set_1_games_played": 13, "tiebreakers_played": 1, "fantasy_score": None}
    assert {k: T.actual(match(), "wta_1", k) for k in want} == want
    m = match(); m["sets"][2]["is_super_tiebreak"] = True
    assert T.actual(m, "wta_1", "total_games") is None
    assert T.actual(match(stats=None), "wta_1", "aces") is None


def entry(**k):
    es = []; T.add_lines(es, [T.read_prop(prop(**k), "underdog")], T0); return es


def test_unsure_results_are_not_guessed():
    late = T0 + datetime.timedelta(hours=20)
    es = entry(); T.settle(es, fake(matches=[match(outcome="RETIRED")]), late); assert es[0]["result"]["status"] == "retired" and "act" not in es[0]["result"]
    for ms in ([], [match(match_date="2027-01-02")], [match(), match(id="m2")], [match(stats=None)], [match(player1={"id": "wta_3", "name": "Other"})]):
        es = entry(); T.settle(es, fake(matches=ms), late); assert "result" not in es[0]
    es = entry(player_id=""); T.settle(es, fake(matches=[match()]), late); assert es[0]["result"]["act"] == 4
    es = entry(); T.settle(es, fake(), T0 + datetime.timedelta(days=8)); assert es[0]["result"]["status"] == "not_found"


def test_next_match_is_a_new_record():
    es = entry(); T.add_lines(es, [T.read_prop(prop(scheduled_at="2027-01-07T20:00:00Z"), "underdog")], T0); assert len(es) == 2


def test_one_app_down_and_unreadable(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    assert T.main(fake([prop(), {"weird": 1}], fail=("prizepicks",)), T0) == 1
    assert len(saved()) == 1 and len(json.load(open("tennis_data/unreadable.json"))) == 1


def test_separate_from_cs2():
    code = open(ROOT + "/tennis_lines.py", encoding="utf-8").read().split('"""', 2)[2]
    assert set(re.findall(r"^import (.+)$", code, re.M)) == {"datetime, glob, json, os, re, sys, unicodedata", "cito_api"}
    for f in ("lines.json", "lines_history", "players.json", "grader"):
        assert f not in code
    wf = open(ROOT + "/.github/workflows/tennis-lines.yml", encoding="utf-8").read()
    assert "group: tennis-lines" in wf and re.findall(r"git add (\S+);", wf) == ["tennis_data", "tennis_picks.json"]
