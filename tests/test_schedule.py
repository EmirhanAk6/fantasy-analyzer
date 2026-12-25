"""Maç takvimi: kaynak okuma, API ucu ve yayın."""
import pandas as pd


def test_schedule_endpoint(client):
    data = client.get("/api/v1/schedule").json()
    assert [g[0] for g in data["games"]] == ["2026-12-22", "2026-12-23"]  # tarihe göre sıralı
    assert data["games"][1][1:3] == ["T0", "T1"]


def test_schedule_is_published(client, go_public):
    from app.services import publish

    assert publish.publish()["errors"] == {}
    c = go_public()
    assert len(c.get("/api/v1/schedule").json()["games"]) == 2


def test_schedule_not_published_yet(client, go_public):
    assert go_public().get("/api/v1/schedule").status_code == 503


def test_source_keeps_regular_season_with_known_teams(monkeypatch):
    from app.sources import nba_stats

    raw = pd.DataFrame({
        "gameId": ["0022600001", "0012600002", "0022600003"],  # 001 = hazırlık maçı
        "gameDateEst": ["2026-12-25T00:00:00Z"] * 3,
        "gameDateTimeUTC": ["2026-12-25T17:00:00Z"] * 3,
        "homeTeam_teamTricode": ["NYK", "LAL", None],  # rakipleri belli olmayan kupa maçı
        "awayTeam_teamTricode": ["CLE", "GSW", None],
    })

    class Fake:
        def __init__(self, **kw): pass
        def get_data_frames(self): return [raw]

    monkeypatch.setattr(nba_stats.scheduleleaguev2, "ScheduleLeagueV2", Fake)
    assert nba_stats.season_games("2026-27").values.tolist() == [["2026-12-25", "NYK", "CLE", "2026-12-25T17:00:00Z"]]
