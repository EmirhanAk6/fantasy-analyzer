"""Canlı eşleşme skoru: redzone JSON'u (dünkü haftalık toplam) + maç akışı (bugün)."""
import copy
from datetime import date

import pytest

from app.sources import yahoo_redzone as rz

# PHI (20) - MIL (15) maçından kısaltılmış akış; 101 ve 102 aktif, 103 yedek, 201 rakipte
PLAYS = """# nba/plays-20.txt
# 2026-11-21T12:44:30-0800
# source_sequence_number=9
P|20|1|1|S
J|20|2|1|12:00|101|201|20|102
S|20|3|1|11:44|0|3|20|101|102|0|82|R0000|3|1
S|20|4|1|11:26|0|3|15|201|0|101|1|R0627|2|0
R|20|5|1|11:26|20|102|D
S|20|6|1|11:12|0|5|20|102|0|0|5|R0000|2|1
E|20|7|1|10:55|20|101|15|201
F|20|8|1|10:48|F|14|20|102|0
F|20|9|1|10:48|T|24|20|102|0
S|20|10|1|10:40|0|5|20|101|0|0|11|R0014|1|1
S|20|11|1|10:40|0|5|20|101|0|0|12|R0014|1|0
S|20|12|1|10:30|0|5|20|103|0|0|1|R0014|2|1
R|20|13|1|10:20|15|0|O
F|20|14|1|10:10|V|5|15|0|0
P|20|15|1|E
l|20|15|101|0
"""

REDZONE = {"service": {
    "inactivePositions": ["BN", "--", "IL"],
    "leagues": {"999": {
        "lastUpdatedDate": "2026-11-20",
        "weekInfo": {"week": 5},
        "stats": [
            {"id": "0", "displayOnMatchup": False, "isScoring": False},
            {"id": "4", "displayOnMatchup": False, "isScoring": False},
            {"id": "3", "displayOnMatchup": False, "isScoring": False},
            {"id": "5", "displayOnMatchup": True, "isScoring": True},
            {"id": "12", "displayOnMatchup": True, "isScoring": True},
            {"id": "15", "displayOnMatchup": True, "isScoring": True},
            {"id": "16", "displayOnMatchup": True, "isScoring": True},
            {"id": "19", "displayOnMatchup": True, "isScoring": True},
        ],
        "matchupGroups": [{"matchups": [["1", "2"]]}],
        "teams": {
            "1": {"name": "Biz", "players": [
                {"id": "101", "position": "PG", "stats": {"0": 2, "3": 20, "4": 10, "5": 0.5, "12": 30, "15": 5, "16": 4, "19": 2}},
                {"id": "102", "position": "Util", "stats": []},
                {"id": "103", "position": "BN", "stats": {"0": 1, "3": 10, "4": 2, "5": 0.2, "12": 6, "15": 1, "16": 0, "19": 0}},
                {"id": "104", "position": "--", "stats": {"0": 1, "3": 10, "4": 5, "5": 0.5, "12": 12, "15": 3, "16": 1, "19": 1}},
            ]},
            "2": {"name": "Onlar", "players": [
                {"id": "201", "position": "C", "stats": {"0": 3, "3": 40, "4": 20, "5": 0.5, "12": 50, "15": 20, "16": 2, "19": 6}},
            ]},
        },
    }},
}}


def test_parse_plays_box_score():
    day, boxes, unknown = rz.parse_plays(PLAYS)
    assert day == date(2026, 11, 21)
    assert unknown == set()
    assert boxes["101"] == {"FGA": 1, "FGM": 1, "3PTA": 1, "3PTM": 1, "PTS": 4, "BLK": 1, "TO": 1,
                            "FTA": 2, "FTM": 1, "DD": 0, "TD": 0}
    # asist, ribaund, hücum faulü top kaybı
    assert boxes["102"]["AST"] == 1 and boxes["102"]["REB"] == 1 and boxes["102"]["DREB"] == 1
    assert boxes["102"]["TO"] == 1 and boxes["102"]["PTS"] == 2
    assert boxes["201"]["ST"] == 1 and boxes["201"]["FGA"] == 1 and boxes["201"]["PTS"] == 0
    assert "0" not in boxes  # takım ribaundu / takım ihlali oyuncuya yazılmaz


def test_parse_plays_reports_unknown_rows():
    _, _, unknown = rz.parse_plays("Z|1|2\nF|20|1|1|1:00|Q|3|20|5|0\nF|20|2|1|1:00|V|8|20|7|0\n")
    assert unknown == {"Z", "F|Q|3", "F|V|8"}


def test_parse_plays_empty_game_file():
    day, boxes, _ = rz.parse_plays("# nba/plays-6.txt\n# 2026-11-21T04:01:42-0800\n# source_sequence_number=1\nl|6|0|0|0\n")
    assert day == date(2026, 11, 21) and boxes == {}


def test_late_game_counts_for_start_day():
    day, _, _ = rz.parse_plays("# 2026-11-22T00:40:00-0800\n")
    assert day == date(2026, 11, 21)


def test_build_scoreboard_week_totals_plus_today():
    _, live, _ = rz.parse_plays(PLAYS)
    out = rz.build_scoreboard(copy.deepcopy(REDZONE), live)
    assert out["week"] == "5" and out["last_updated"] == "2026-11-20"
    m = out["matchups"][0]
    assert [c["name"] for c in m["categories"]] == ["FG%", "PTS", "REB", "AST", "TO"]
    biz, onlar = m["teams"]
    # Hafta: 101 + 103 (yedekteyken değil, aktifken toplanmış) + 104 (bırakılan); bugün: sadece aktif 101 ve 102
    assert biz["stats"] == {"FG%": ".452", "PTS": "54", "REB": "10", "AST": "6", "TO": "5"}
    # 201'in bugünkü maçı sayılır (aktif slot)
    assert onlar["stats"] == {"FG%": ".488", "PTS": "50", "REB": "20", "AST": "2", "TO": "6"}
    assert biz["wins"] == 3 and onlar["wins"] == 2  # PTS, AST, TO bizim; FG% ve REB onların
    assert m["categories"][4]["winner"] == "1"  # TO: az olan kazanır


def test_build_scoreboard_bench_player_today_not_counted():
    data = copy.deepcopy(REDZONE)
    out = rz.build_scoreboard(data, {"103": {"PTS": 40, "FGA": 10, "FGM": 10}})
    assert out["matchups"][0]["teams"][0]["stats"]["PTS"] == "48"


def test_old_games_are_skipped(monkeypatch):
    texts = {20: PLAYS, 6: "# 2026-11-20T21:00:00-0800\nS|6|1|1|1:00|0|2|6|101|0|0|1|R0|2|1\n"}
    monkeypatch.setattr(rz, "_fetch_plays", lambda s, tid: texts.get(tid))
    boxes = rz.todays_boxes(date(2026, 11, 20))
    assert boxes["101"]["PTS"] == 4  # 20 Kasım maçı (zaten haftalık toplamda) tekrar eklenmez


@pytest.fixture
def redzone_ok(client, monkeypatch):
    from app.services import matchups

    calls = []

    def scoreboard(lid):
        calls.append(lid)
        out = rz.build_scoreboard(copy.deepcopy(REDZONE), {})
        return out | {"league_id": lid, "source": "yahoo_redzone"}

    monkeypatch.setattr(rz, "scoreboard", scoreboard)
    matchups._cache.clear()
    yield calls
    matchups._cache.clear()


def test_current_week_uses_redzone(redzone_ok):
    from app.services import matchups

    data = matchups.get_matchups("123")
    assert data["source"] == "yahoo_redzone" and data["week"] == "5"
    assert matchups.get_matchups("123", "5")["source"] == "yahoo_redzone"


def test_past_week_uses_page(redzone_ok):
    from app.services import matchups

    matchups.get_matchups("123")
    assert matchups.get_matchups("123", "4")["source"] == "yahoo_web"


def test_redzone_failure_falls_back_to_page(client):
    from app.services import matchups

    matchups._cache.clear()
    assert matchups.get_matchups("123")["source"] == "yahoo_web"
    matchups._cache.clear()


def test_unknown_display_column_is_skipped():
    data = copy.deepcopy(REDZONE)
    data["service"]["leagues"]["999"]["stats"].append({"id": "2", "displayOnMatchup": True, "isScoring": False})
    m = rz.build_scoreboard(data, {})["matchups"][0]
    assert [c["name"] for c in m["categories"]] == ["FG%", "PTS", "REB", "AST", "TO"]


def test_unknown_scoring_category_raises():
    data = copy.deepcopy(REDZONE)
    data["service"]["leagues"]["999"]["stats"].append({"id": "2", "displayOnMatchup": True, "isScoring": True})
    with pytest.raises(RuntimeError):
        rz.build_scoreboard(data, {})
