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


# ---------- Gün gün maçlar ----------
def _two_team_box():
    """2026-11-01 (g0) ve 2026-11-02 (g1): ATL ile rakibi; 3. gün süren maç (WL yok)."""
    rows = []
    for d, (wl, matchup, opp_matchup) in enumerate([("W", "ATL vs. NYK", "NYK @ ATL"), ("L", "ATL @ NYK", "NYK vs. ATL"),
                                                    (None, "ATL vs. NYK", "NYK @ ATL")]):
        for pid, name, tid, team, pts, mins in ((1000, NAMES[0], 1, "ATL", 20, 30.4), (1001, NAMES[1], 1, "ATL", 11, 35),
                                                (1002, NAMES[2], 2, "NYK", 25, 33)):
            other = {"W": "L", "L": "W", None: None}[wl]
            rows.append({"PLAYER_ID": pid, "PLAYER_NAME": name, "TEAM_ID": tid, "TEAM_ABBREVIATION": team, "GAME_ID": f"g{d}",
                         "GAME_DATE": f"2026-11-{d + 1:02d}T00:00:00", "MATCHUP": matchup if tid == 1 else opp_matchup,
                         "WL": wl if tid == 1 else other, "MIN": mins, "PTS": pts, "REB": 5, "AST": 7, "STL": 1, "BLK": 0,
                         "FG3M": 2, "FGM": 8, "FGA": 17, "FTM": 2, "FTA": 3, "TOV": 3})
    return pd.DataFrame(rows)


def test_games_by_day(client, monkeypatch):
    from app.sources import nba_stats

    monkeypatch.setattr(nba_stats, "player_box_scores", lambda season: _two_team_box())
    data = client.get("/api/v1/games").json()
    assert data["dates"] == ["2026-11-01", "2026-11-02"]  # süren maç sayılmaz
    assert [d["date"] for d in data["days"]] == ["2026-11-02"]  # aralık yoksa son maç günü
    week = client.get("/api/v1/games?start=2026-10-27&end=2026-11-02").json()["days"]
    first, second = week[0]["games"][0], week[1]["games"][0]
    assert (first["home"], first["away"], first["home_score"], first["away_score"]) == ("ATL", "NYK", 31, 25)
    assert (second["home"], second["away"], second["home_score"], second["away_score"]) == ("NYK", "ATL", 25, 31)
    assert [(p["id"], p["home"]) for p in first["players"]] == [(1001, True), (1002, False), (1000, True)]  # süreye göre
    assert first["players"][2]["PTS"] == 20 and first["players"][2]["MIN"] == 30.4
    assert client.get("/api/v1/games?start=2026-11-05").json()["days"] == []
    assert client.get("/api/v1/games?start=2026-11-01&end=2026-11-08").status_code == 400
    assert client.get("/api/v1/games?end=2026-11-08").status_code == 400
    assert client.get("/api/v1/games?start=dun").status_code == 422


def test_games_empty_season_and_source_error(client, monkeypatch):
    from app.services import game_logs
    from app.sources import nba_stats

    assert client.get("/api/v1/games").json() == {"dates": [], "days": []}
    game_logs._cache.clear()

    def fail(season):
        raise RuntimeError("stats.nba.com yanıt vermedi")

    monkeypatch.setattr(nba_stats, "player_box_scores", fail)
    assert client.get("/api/v1/games").status_code == 502


def test_games_published_day_by_day(client, target, go_public, monkeypatch):
    """Her gün ayrı kayıt: yeni maç günü gelince eski günler tekrar gönderilmez; site yanıtı canlıyla aynı."""
    from app.config import PUBLISH_SHARED_ID
    from app.services import game_logs, publish
    from app.sources import nba_stats

    full = _two_team_box()
    monkeypatch.setattr(nba_stats, "player_box_scores", lambda season: full[full["GAME_ID"] == "g0"])
    assert {"box:days", "box:2026-11-01"} <= set(publish.publish()["sent"][PUBLISH_SHARED_ID])
    game_logs._cache.clear()
    monkeypatch.setattr(nba_stats, "player_box_scores", lambda season: full)
    sent = set(publish.publish()["sent"][PUBLISH_SHARED_ID])
    assert {"box:days", "box:2026-11-02"} <= sent and "box:2026-11-01" not in sent
    url = "/api/v1/games?start=2026-11-01&end=2026-11-02"
    live = client.get(url).json()
    assert len(live["days"]) == 2 and go_public().get(url).json() == live


def test_games_not_published_yet(go_public):
    assert go_public().get("/api/v1/games").status_code == 503
