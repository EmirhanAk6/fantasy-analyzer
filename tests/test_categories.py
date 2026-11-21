"""Lige göre kategoriler: 3PT% ve DD gibi standart dışı kategoriler eşleşme sayfasından okunur."""
import copy

import pytest

from app.config import CATS

CAT_LEAGUE_SCOREBOARD = {
    "week": "4", "source": "yahoo_web",
    "matchups": [{
        "week": "4", "status": None,
        "categories": [
            {"name": n, "display_only": n == "FGM/A", "winner": None}
            for n in ["FGM/A", "FG%", "FT%", "3PT%", "PTS", "REB", "AST", "ST", "BLK", "TO", "DD"]
        ],
        "teams": [
            {"team_key": "1", "name": "Team 0", "stats": {}, "wins": 0, "ties": 0},
            {"team_key": "2", "name": "Team 1", "stats": {}, "wins": 0, "ties": 0},
        ],
    }],
}
LEAGUE_CATS = ["FG_PCT", "FT_PCT", "FG3_PCT", "PTS", "REB", "AST", "STL", "BLK", "TOV", "DD2"]


@pytest.fixture
def cat_league(client, monkeypatch):
    """456 numaralı lig 3PT% ve DD ile oynuyor (3PTM yok); diğer ligler standart."""
    from conftest import SCOREBOARD
    from app.services import categories
    from app.sources import yahoo_web

    def scoreboard(lid, week=None):
        data = CAT_LEAGUE_SCOREBOARD if lid == "456" else SCOREBOARD
        return copy.deepcopy(data) | {"week": week or "4"}

    monkeypatch.setattr(yahoo_web, "scoreboard", scoreboard)
    categories.clear_cache()
    yield client
    categories.clear_cache()


def test_from_yahoo():
    from app.services.categories import from_yahoo

    assert from_yahoo(["FGM/A*", "FG%", "3PTM", "ST", "TO", "A/T", "DD", "TD", "OREB", "?"]) == \
        ["FG_PCT", "FG3M", "STL", "TOV", "ATO", "DD2", "TD3", "OREB"]


def test_player_table_has_extra_categories(client):
    p = client.get("/api/v1/players", params={"limit": 5}).json()
    assert p["categories"] == CATS
    row = p["items"][0]
    for key in ("FG3_PCT", "FG3_PCT_Z", "FG3_PCT_L15", "DD2", "DD2_Z", "DD2_ROS", "TD3_Z", "OREB_Z", "ATO", "ATO_Z"):
        assert key in row, key
    # Standart ligde toplam Z = 9 kategorinin toplamı
    assert row["TOTAL_Z"] == pytest.approx(sum(row[f"{c}_Z"] for c in CATS), abs=0.01)


def test_league_with_3pt_pct_and_dd(cat_league):
    c = cat_league
    teams = c.get("/api/v1/leagues/456/teams").json()
    assert teams["categories"] == LEAGUE_CATS
    t = teams["items"][0]
    assert 0 < t["FG3_PCT"] < 1 and t["DD2"] >= 0
    assert {"FG3_PCT_RANK", "DD2_RANK", "FG3_PCT_ROS", "DD2_ROS"} <= set(t)
    assert "FG3M_RANK" not in t  # bu ligde 3PTM kategori değil
    # Takımın toplam Z'si ligin kategorilerinin Z toplamı
    assert t["TOTAL_Z"] == pytest.approx(sum(t[f"{k}_Z"] for k in LEAGUE_CATS), abs=0.05)

    players = c.get("/api/v1/players", params={"league_id": "456", "limit": 400}).json()
    assert players["categories"] == LEAGUE_CATS
    for row in players["items"][:5]:
        assert row["TOTAL_Z"] == pytest.approx(sum(row[f"{k}_Z"] for k in LEAGUE_CATS), abs=0.01)
    # Standart lig etkilenmez
    assert c.get("/api/v1/leagues/123/teams").json()["categories"] == CATS


def test_categories_fall_back_when_scoreboard_fails(client, monkeypatch):
    from app.services import categories
    from app.sources import yahoo_web

    def broken(lid, week=None):
        raise RuntimeError("Yahoo kapalı")

    monkeypatch.setattr(yahoo_web, "scoreboard", broken)
    categories.clear_cache()
    assert client.get("/api/v1/players", params={"league_id": "789", "limit": 1}).json()["categories"] == CATS


def test_old_published_table_without_new_columns(cat_league, monkeypatch):
    """Site yeni koda geçti ama bilgisayar henüz eski oyuncu tablosunu göndermiş olabilir: çökmemeli."""
    from app.api import v1

    real = v1.build_player_table

    def old_table():
        df = real()
        drop = [c for c in df.columns if c.startswith(("FG3A", "FG3_PCT", "DD2", "TD3", "OREB", "DREB", "ATO"))]
        return df.drop(columns=drop)

    monkeypatch.setattr(v1, "build_player_table", old_table)
    r = cat_league.get("/api/v1/leagues/456/teams")
    assert r.status_code == 200
    assert r.json()["items"][0]["FG3_PCT"] == 0
    assert cat_league.get("/api/v1/players", params={"league_id": "456"}).status_code == 200
