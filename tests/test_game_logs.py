"""Maç kayıtları: kutu skorların ayrıştırılması, canlı uç, takas oylaması açık ligin yayını."""
import pandas as pd

from tests.conftest import NAMES


def _box():
    rows = []
    for i, pid in enumerate((1000, 1001)):
        for d in range(12):
            rows.append({
                "PLAYER_ID": pid, "PLAYER_NAME": NAMES[i], "TEAM_ID": 1, "TEAM_ABBREVIATION": "ATL",
                "GAME_ID": f"g{d}", "GAME_DATE": f"2026-11-{d + 1:02d}T00:00:00",
                "MATCHUP": "ATL @ BOS" if d % 2 else "ATL vs. NYK", "WL": "W" if d % 3 else "L",
                "MIN": 30.5, "PTS": 20 + d, "REB": 5, "AST": 7, "STL": 1, "BLK": 0, "FG3M": 2,
                "FGM": 8, "FGA": 17, "FTM": 2, "FTA": 3, "TOV": 3,
            })
    return pd.DataFrame(rows)


def test_game_rows_newest_first_with_opponent():
    from app.services.game_logs import game_rows

    rows = game_rows(_box()[lambda d: d["PLAYER_ID"] == 1000], limit=3)
    assert [r["date"] for r in rows] == ["2026-11-12", "2026-11-11", "2026-11-10"]
    assert rows[0] == {"date": "2026-11-12", "opp": "BOS", "home": False, "wl": "W", "MIN": 30.5, "PTS": 31,
                       "REB": 5, "AST": 7, "STL": 1, "BLK": 0, "FG3M": 2, "FGM": 8, "FGA": 17, "FTM": 2, "FTA": 3, "TOV": 3}
    assert rows[1]["opp"] == "NYK" and rows[1]["home"] is True


def test_live_endpoint(client, monkeypatch):
    from app.sources import nba_stats

    monkeypatch.setattr(nba_stats, "player_box_scores", lambda season: _box())
    data = client.get("/api/v1/players/1001/games?limit=5").json()
    assert data["player_id"] == 1001 and len(data["items"]) == 5
    assert client.get("/api/v1/players/1999/games").json()["items"] == []
    assert client.get("/api/v1/players/1001/games?limit=11").status_code == 422


def test_live_endpoint_source_error(client, monkeypatch):
    from app.sources import nba_stats

    def fail(season):
        raise RuntimeError("stats.nba.com yanıt vermedi")

    monkeypatch.setattr(nba_stats, "player_box_scores", fail)
    assert client.get("/api/v1/players/1001/games").status_code == 502


def test_published_for_all_players(client, go_public, target, monkeypatch):
    """Oyuncu tablosundaki herkesin son maçları ortak kayıtla yayına gider; site ligden bağımsız okur."""
    from app.config import PUBLISH_SHARED_ID
    from app.services import publish
    from app.sources import nba_stats

    monkeypatch.setattr(nba_stats, "player_box_scores", lambda season: _box())
    res = publish.publish()
    assert "game_logs" in res["sent"][PUBLISH_SHARED_ID] and "game_logs" not in res["sent"]["123"]
    assert res["errors"] == {}

    c = go_public()
    items = c.get("/api/v1/players/1000/games?limit=10").json()["items"]
    assert len(items) == 10 and items[0]["date"] == "2026-11-12"
    assert len(c.get("/api/v1/players/1001/games?league_id=123&limit=3").json()["items"]) == 3
    assert c.get("/api/v1/players/1039/games").json()["items"] == []
    assert c.get("/api/v1/players/1000/games?league_id=999").status_code == 404  # yayında olmayan lig


def test_public_before_game_logs_published(go_public):
    c = go_public()
    assert c.get("/api/v1/players/1000/games").status_code == 503
