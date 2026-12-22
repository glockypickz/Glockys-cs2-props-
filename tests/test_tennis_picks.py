import datetime, json, os, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); sys.path.insert(0, ROOT)
import tennis_picks as K
NOW = datetime.datetime(2027, 1, 5, 9, tzinfo=K.UTC)
h = lambda n: NOW + datetime.timedelta(hours=n)


def pl(i, elo, **k):
    return dict({"id": i, "name": i.upper(), "elo": {"overall": elo, "hard": elo, "matches_rated": 90}}, **k)


def up(**k):
    return dict({"id": "u1", "match_id": "u1", "scheduled_at": "2027-01-05T20:00:00Z", "surface": "Hard", "tournament_name": "Brisbane", "tournament_id": "atp_1", "player1": pl("a", 2100), "player2": pl("b", 2000)}, **k)


def past(w="a", l="z", date="2027-01-02", ws=70, ls=60, **k):
    return dict({"match_date": date, "outcome": "COMPLETED", "level": "A", "winner_id": w, "loser_id": l, "elo": {"winner_elo_pre": 2000, "loser_elo_pre": 2000},
                 "stats": {"winner": {"serve_points": 100, "service_points_won": ws}, "loser": {"serve_points": 100, "service_points_won": ls}}}, **k)


def fake(upcoming, matches=None):
    def get(path, params=None, tries=1):
        if path.endswith("/upcoming"): return {"items": upcoming}
        if "/tournaments/" in path: return {"tier": "ATP 250", "level": "J" if path.endswith("atp_9") else "A"}
        return {"items": (matches or {}).get(path.split("/")[3], [])}
    return get


def test_chance_is_symmetric():
    p = K.chance(2100, 2000, 2050, 2060, .02, -.01)
    assert abs(p + K.chance(2000, 2100, 2060, 2050, -.01, .02) - 1) < 1e-12 and .5 < p < .8


def test_form_uses_only_earlier_ranked_matches():
    f, w, l = K.form([past()], "a", NOW); assert abs(f - .10 / 5) < 1e-9 and (w, l) == (1, 0)
    f, w, l = K.form([past()], "z", NOW); assert abs(f + .10 / 5) < 1e-9 and (w, l) == (0, 1)
    for bad in (past(date="2027-01-05"), past(date="2026-11-01"), past(level="15"), past(outcome="RETIREMENT"), past(is_doubles=True)):
        assert K.form([bad], "a", NOW) == (0.0, 0, 0)


def test_pick_lock_settle(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path); read = lambda: json.load(open("tennis_picks.json"))
    K.main(fake([up()]), NOW); first = read()["picks"][0]; assert first["p"] > .5 and first["level"] == "ATP 250"
    K.main(fake([up(player1=pl("a", 1500))]), h(12)); assert read()["picks"][0]["p"] == first["p"]          # started: locked
    K.main(fake([], {"a": [past("b", "a", "2027-01-05")]}), h(20)); o = read()
    assert o["picks"] == [] and o["record"]["l"] == 1 and o["recent"][0]["result"]["won"] == 2
    assert sorted(os.listdir(tmp_path)) == ["tennis_data", "tennis_picks.json"]


def test_retired_matches_do_not_count(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path); K.main(fake([up()]), NOW)
    K.main(fake([], {"a": [past("b", "a", "2027-01-05", outcome="RETIREMENT")]}), h(20))
    assert json.load(open("tennis_picks.json"))["record"] == {"w": 0, "l": 0, "hw": 0, "hl": 0}


def test_no_pick_when_untested_or_unrated(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    new = pl("b", 2000); new["elo"]["matches_rated"] = 5
    K.main(fake([up(id="itf_1", match_id="itf_1"), up(id="u2", match_id="u2", tournament_name="W35 Oslo"), up(id="u3", match_id="u3", player2=new), up(id="u4", match_id="u4", is_doubles=True), up(id="u6", match_id="u6", tournament_id="atp_9"), up(id="u7", match_id="u7", tournament_name="International, Exhibition"), up(id="u5", match_id="u5", scheduled_at="2027-01-09T20:00:00Z")]), NOW)
    o = json.load(open("tennis_picks.json")); assert o["picks"] == [] and o["itf"] == 2
