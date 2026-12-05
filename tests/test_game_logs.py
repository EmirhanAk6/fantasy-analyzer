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
    assert rows[0] == {"date": "2026-11-12", "opp": "BOS", "home": False, "wl": "W", "dnp": False, "MIN": 30.5, "PTS": 31,
                       "REB": 5, "AST": 7, "STL": 1, "BLK": 0, "FG3M": 2, "FGM": 8, "FGA": 17, "FTM": 2, "FTA": 3, "TOV": 3}
    assert rows[1]["opp"] == "NYK" and rows[1]["home"] is True


def test_missed_team_games_are_zero_rows():
    """Takımı oynayıp oyuncunun çıkmadığı maçlar 0 istatistikle ve dnp işaretiyle gelir."""
    from app.services.game_logs import game_rows, team_games

    box = _box()
    box = box[~((box["PLAYER_ID"] == 1000) & box["GAME_ID"].isin(["g10", "g11"]))]
    rows = game_rows(box[box["PLAYER_ID"] == 1000], limit=2, teams=team_games(box))
    assert [(r["date"], r["dnp"]) for r in rows] == [
        ("2026-11-12", True), ("2026-11-11", True), ("2026-11-10", False), ("2026-11-09", False)]
    assert rows[0]["PTS"] == 0 and rows[0]["MIN"] == 0 and rows[0]["opp"] == "BOS" and rows[0]["wl"] == "W"


def test_long_absence_keeps_played_games():
    """Uzun sakatlık: limit oynadığı maçlara uygulanır, kaçırdığı maçlar onların üstünde ayrıca gelir."""
    from app.services.game_logs import game_rows, team_games

    box = _box()
    box = box[~((box["PLAYER_ID"] == 1000) & box["GAME_ID"].isin([f"g{i}" for i in range(4, 12)]))]
    rows = game_rows(box[box["PLAYER_ID"] == 1000], limit=3, teams=team_games(box))
    assert [r["dnp"] for r in rows] == [True] * 8 + [False] * 3


def test_missed_games_follow_trades():
    """Takas edilen oyuncu: eski takımın sonraki maçları ve yeni takımın önceki maçları DNP sayılmaz."""
    from app.services.game_logs import game_rows, team_games

    box = _box()
    other = box[box["PLAYER_ID"] == 1001].assign(TEAM_ID=2, TEAM_ABBREVIATION="BOS", PLAYER_ID=1002)
    box = pd.concat([box, other], ignore_index=True)
    # 1000: g0-g5 takım 1, g6 kaçırdı, g7-g11 takım 2
    p = box[(box["PLAYER_ID"] == 1000) & box["GAME_ID"].isin([f"g{i}" for i in range(6)])]
    p2 = box[(box["PLAYER_ID"] == 1002) & box["GAME_ID"].isin([f"g{i}" for i in range(7, 12)])].assign(PLAYER_ID=1000)
    rows = game_rows(pd.concat([p, p2]), limit=12, teams=team_games(box))
    assert len(rows) == 12 and [r["date"] for r in rows if r["dnp"]] == ["2026-11-07"]


def test_live_endpoint(client, monkeypatch):
    from app.sources import nba_stats

    monkeypatch.setattr(nba_stats, "player_box_scores", lambda season: _box())
    data = client.get("/api/v1/players/1001/games?limit=5").json()
    assert data["player_id"] == 1001 and len(data["items"]) == 5
    assert client.get("/api/v1/players/1999/games").json()["items"] == []
    assert len(client.get("/api/v1/players/1001/games?limit=100").json()["items"]) == 12  # tüm sezon
    assert client.get("/api/v1/players/1001/games?limit=101").status_code == 422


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
    # Tüm sezon: ayrı, sıkıştırılmış kayıttan (oyuncu penceresi)
    assert "season_games" in res["sent"][PUBLISH_SHARED_ID]
    season = c.get("/api/v1/players/1000/games?limit=100").json()["items"]
    assert len(season) == 12 and season[-1]["date"] == "2026-11-01" and season[0]["PTS"] == 31
    assert c.get("/api/v1/players/1000/games?limit=101").status_code == 422


def test_season_games_compact_roundtrip():
    from app.services.game_logs import expand_season, game_rows, season_games, team_games

    box = _box()
    data = season_games(box, [1000])
    assert list(data["players"]) == ["1000"] and isinstance(data["players"]["1000"][0], list)
    assert expand_season(data, 1000) == game_rows(box[box["PLAYER_ID"] == 1000], 100, team_games(box))
    assert expand_season(data, 1001) == []


def test_public_before_game_logs_published(go_public):
    c = go_public()
    assert c.get("/api/v1/players/1000/games").status_code == 503
