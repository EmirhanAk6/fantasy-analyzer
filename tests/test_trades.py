"""Takas karnesi: kadro kayıtlarından takas bulma, takas sonrası toplamlar, yayın."""
import copy
from datetime import date, timedelta

import pandas as pd

from tests.conftest import NAMES, ROSTERS


def test_detect_needs_both_directions():
    from app.services.trades import detect

    days = [
        (date(2026, 12, 1), {"1": ["A One", "B Two"], "2": ["C Three"], "3": ["D Four"]}),
        (date(2026, 12, 2), {"1": ["A One", "C Three"], "2": ["B. Two"], "3": ["D Four"]}),  # 1 ⇄ 2
        (date(2026, 12, 3), {"1": ["C Three"], "2": ["B Two"], "3": ["D Four", "A One"]}),             # tek yön: bırakıldı, 3 aldı
    ]
    assert detect(days) == [(date(2026, 12, 2), "1", "2", ["B. Two"], ["C Three"])]


def test_totals_count_only_games_after_trade():
    from app.services.trades import totals_since

    games = [{"date": "2026-12-05", "dnp": True, "PTS": 0}, {"date": "2026-12-03", "PTS": 20, "TOV": None}, {"date": "2026-12-01", "PTS": 30}]
    r = totals_since(games, "2026-12-02")
    assert (r["gp"], r["team_games"], r["totals"]["PTS"], r["totals"]["TOV"]) == (1, 2, 20, 0)


def _two_days(monkeypatch):
    """Dün ve bugün kaydı: Team 0'dan Player0, Team 1'den Player6 yer değiştirir."""
    from app.services import history, rosters, trades
    from app.sources import nba_stats, yahoo_web

    today = date.today()

    class Yesterday(date):
        @classmethod
        def today(cls):
            return today - timedelta(days=1)

    monkeypatch.setattr(trades, "_season_start", lambda: today - timedelta(days=30))
    monkeypatch.setattr(history, "date", Yesterday)
    assert history.record_snapshot(["123"])["errors"] == {}
    swapped = copy.deepcopy(ROSTERS)
    swapped["Team 0"]["players"][0], swapped["Team 1"]["players"][0] = NAMES[6], NAMES[0]
    monkeypatch.setattr(yahoo_web, "league_rosters", lambda lid: copy.deepcopy(swapped))
    rosters._cache.clear()
    monkeypatch.setattr(history, "date", date)
    assert history.record_snapshot(["123"])["errors"] == {}
    row = dict.fromkeys(nba_stats.BOX_COLS, 1) | {"PLAYER_ID": 1000, "TEAM_ABBREVIATION": "T0", "MATCHUP": "T0 vs. T1", "WL": "W", "PTS": 25}
    box = pd.DataFrame([row | {"GAME_ID": "1", "GAME_DATE": today.isoformat()},
                        row | {"GAME_ID": "2", "GAME_DATE": (today - timedelta(days=5)).isoformat()}])
    monkeypatch.setattr(nba_stats, "player_box_scores", lambda season: box.copy())


def _check(data):
    [t] = data["items"]
    assert (t["a"]["team_name"], t["b"]["team_name"]) == ("Team 0", "Team 1")
    [p] = t["a"]["gives"]
    assert (p["id"], p["gp"], p["totals"]["PTS"]) == (1000, 1, 25)  # takastan önceki maç sayılmaz
    assert t["b"]["gives"][0]["id"] == 1006


def test_trade_report_local_and_published(db_client, go_public, monkeypatch):
    _two_days(monkeypatch)
    _check(db_client.get("/api/v1/leagues/123/trades").json())
    from app.services.publish import publish
    assert publish()["errors"] == {}
    _check(go_public().get("/api/v1/leagues/123/trades").json())


def test_no_database_means_no_trades(client):
    assert client.get("/api/v1/leagues/123/trades").json()["items"] == []
