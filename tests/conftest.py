"""Test ortamı: dış kaynaklar (nba_api, ESPN, Yahoo) sahte verilerle değiştirilir; internet gerekmez."""
import os

os.environ.setdefault("PANEL_USER", "test")
os.environ.setdefault("PANEL_PASSWORD", "test-password-123")  # security.py .env yazmasın

import numpy as np
import pandas as pd
import pytest
from fastapi.testclient import TestClient

N = 40
NAMES = [f"Player{i} Name" for i in range(N)]
NAMES[3] = "Yanic Konan Niederhäuser"
NAMES[7] = "Darius Acuff Jr."
STAT_RANGES = [("PTS", 30), ("REB", 12), ("AST", 9), ("STL", 2), ("BLK", 2), ("FG3M", 4), ("TOV", 4), ("FGM", 11), ("FTM", 7)]
TOTAL = ["MIN", "PTS", "REB", "OREB", "DREB", "AST", "STL", "BLK", "FG3M", "FG3A", "FGM", "FGA", "FTM", "FTA", "TOV", "DD2", "TD3"]


def _frames():
    rng = np.random.default_rng(1)
    team_ids = 1610612700 + (np.arange(N) % 4)
    gp = rng.integers(5, 14, N)
    pg = pd.DataFrame({
        "PLAYER_ID": np.arange(1000, 1000 + N), "TEAM_ID": team_ids, "PLAYER_NAME": NAMES,
        "TEAM_ABBREVIATION": [f"T{t % 4}" for t in team_ids], "GP": gp, "MIN": rng.uniform(5, 38, N).round(1),
    })
    for col, hi in STAT_RANGES:
        pg[col] = rng.uniform(0.1, hi, N).round(1)
    pg["FGA"] = (pg["FGM"] * rng.uniform(1.6, 2.4, N)).round(1)
    pg["FTA"] = (pg["FTM"] * rng.uniform(1.1, 1.5, N)).round(1)
    pg["FG_PCT"] = (pg["FGM"] / pg["FGA"]).round(3)
    pg["FT_PCT"] = (pg["FTM"] / pg["FTA"]).round(3)
    # Ek kategoriler (3PT%, DD, TD, OREB/DREB) ayrı üreteçle: mevcut değerler değişmesin
    rng2 = np.random.default_rng(2)
    pg["FG3A"] = (pg["FG3M"] * rng2.uniform(2.2, 3.2, N)).round(1)
    pg["FG3_PCT"] = (pg["FG3M"] / pg["FG3A"]).round(3)
    pg["OREB"] = (pg["REB"] * rng2.uniform(0.15, 0.35, N)).round(1)
    pg["DREB"] = (pg["REB"] - pg["OREB"]).round(1)
    pg["DD2"] = rng2.uniform(0, 0.8, N).round(2)
    pg["TD3"] = rng2.uniform(0, 0.1, N).round(2)
    tot = pg.copy()
    for c in TOTAL:
        tot[c] = (pg[c] * gp).round(0)
    recent = tot.copy()
    recent["GP"] = rng.integers(0, 6, N)
    for c in TOTAL:
        recent[c] = (pg[c] * recent["GP"]).round(0)
    teams = pd.DataFrame({"TEAM_ID": sorted(set(team_ids)), "GP": [12, 13, 11, 12]})
    return pg, tot, recent.iloc[5:], teams


PG, TOT, RECENT, TEAMS = _frames()

# NBA kadro listesi: sadece iki oyuncu var (pozisyonları G, F-C); gerisi "-" olmalı
POSITIONS = PG.loc[PG["PLAYER_ID"].isin([1000, 1001]), ["PLAYER_ID", "PLAYER_NAME", "TEAM_ID", "TEAM_ABBREVIATION"]].assign(
    POSITION=["G", "F-C"]).reset_index(drop=True)

ROSTERS = {
    f"Team {k}": {
        "team_id": k + 1, "rank": k + 1, "record": f"{4 - k}-{k}-0",
        "players": [n.replace("Yanic", "Y.") for n in NAMES[k * 6:(k + 1) * 6]] + (["Ghost Player"] if k == 0 else []),
    }
    for k in range(3)
}
INJURIES = {
    "Player1 Name": {"INJ_STATUS": "Out", "INJ_TYPE": "Knee", "INJ_RETURN": "2099-01-01", "INJ_NOTE": "", "INJ_DATE": ""},
    "Player2 Name": {"INJ_STATUS": "Day-To-Day", "INJ_TYPE": "", "INJ_RETURN": None, "INJ_NOTE": "", "INJ_DATE": ""},
}
ROSTER_SETTINGS = {
    "positions": ["PG", "SG", "G", "SF", "PF", "F", "C", "C", "Util", "Util", "BN", "BN", "BN", "IL", "IL", "IL"],
    "il_statuses": ["Injured (IL-eligible)", "Out (short-term injury)", "Out For Season"],
}
SCOREBOARD = {
    "week": "4", "source": "yahoo_web",
    "matchups": [{
        "week": "4", "status": None,
        "categories": [{"name": "PTS", "display_only": False, "winner": "1"}],
        "teams": [
            {"team_key": "1", "name": "Team 0", "stats": {"PTS": "500"}, "wins": 1, "ties": 0},
            {"team_key": "2", "name": "Team 1", "stats": {"PTS": "400"}, "wins": 0, "ties": 0},
        ],
    }],
}


SCHEDULE = pd.DataFrame([
    ["2026-12-23", "T0", "T1", "2026-12-24T00:00:00Z"],
    ["2026-12-22", "T2", "T3", "2026-12-23T01:00:00Z"],
], columns=["DATE", "HOME", "AWAY", "START"])


@pytest.fixture
def client(monkeypatch, tmp_path):
    import copy

    from app.services import availability, game_logs, injuries, leagues, matchups, players, rosters, trades
    from app.sources import espn, nba_stats, yahoo_redzone, yahoo_web

    def fake_player_stats(season, per_mode="PerGame", date_from=None, date_to=None):
        return (PG if per_mode == "PerGame" else RECENT if date_from else TOT).copy()

    monkeypatch.setattr(nba_stats, "player_stats", fake_player_stats)
    monkeypatch.setattr(nba_stats, "team_totals", lambda season: TEAMS.copy())
    monkeypatch.setattr(nba_stats, "player_index", lambda season: POSITIONS.copy())

    # Maç kayıtları/takvim varsayılan olarak yok: oynama oranı yedek yöntemle (test_availability.py kendi verisini verir)
    def no_game_logs(season):
        raise RuntimeError("testte maç kaydı yok")

    for name in ("player_game_logs", "team_game_logs", "season_schedule"):
        monkeypatch.setattr(nba_stats, name, no_game_logs)
    monkeypatch.setattr(nba_stats, "season_games", lambda season: SCHEDULE.copy())
    # Kutu skorlar varsayılan olarak boş (yayında "game_logs" boş gider); test_game_logs.py kendi verisini verir
    monkeypatch.setattr(nba_stats, "player_box_scores", lambda season: pd.DataFrame(columns=nba_stats.BOX_COLS))
    monkeypatch.setattr(espn, "fetch_injury_report", lambda: copy.deepcopy(INJURIES))
    monkeypatch.setattr(yahoo_web, "league_rosters", lambda lid: copy.deepcopy(ROSTERS))
    monkeypatch.setattr(yahoo_web, "league_trades", lambda lid, year: [])
    trades._cache.clear()
    monkeypatch.setattr(yahoo_web, "my_leagues", lambda: [{"id": "123", "name": "Lig", "my_team_id": "1", "my_team_name": "Team 0"}])
    monkeypatch.setattr(yahoo_web, "league_name", lambda lid: f"Arkadaş Ligi {lid}")
    monkeypatch.setattr(yahoo_web, "league_exists", lambda lid: True)
    monkeypatch.setattr(yahoo_web, "league_roster_settings", lambda lid: copy.deepcopy(ROSTER_SETTINGS))
    monkeypatch.setattr(yahoo_web, "player_positions", lambda lid: [])  # test_positions.py kendi verisini verir
    monkeypatch.setattr(yahoo_web, "scoreboard", lambda lid, week=None: copy.deepcopy(SCOREBOARD) | {"week": week or "4"})

    def no_redzone(lid):
        raise RuntimeError("testte redzone yok")

    monkeypatch.setattr(yahoo_redzone, "scoreboard", no_redzone)
    # Yahoo API ayarlı değil gibi davran; varsayılan lig geçici dosyadan
    monkeypatch.setattr(rosters, "api_league_for", lambda lid: None)
    monkeypatch.setattr(matchups, "api_league_for", lambda lid: None)
    (tmp_path / "league_id.txt").write_text("123")
    monkeypatch.setattr(rosters, "LEAGUE_ID_FILE", tmp_path / "league_id.txt")
    monkeypatch.setattr(rosters, "YAHOO_CONFIG_FILE", tmp_path / "yahoo_config.json")
    monkeypatch.setattr(rosters, "LEAGUE_ROSTERS_FILE", tmp_path / "league_rosters.json")

    # Testler gerçek veritabanına (.env'deki DATABASE_URL) asla bağlanmaz
    from app.db import session as db
    monkeypatch.setattr(db, "database_url", lambda: None)
    db.set_engine(None)

    from app.services import categories, positions, roster_slots, schedule
    positions.clear_cache()
    for cache in (schedule._cache, roster_slots._cache, players._cache, players._prev_cache, availability._history_cache, availability._current_cache, rosters._cache, matchups._cache, leagues._cache, categories._cache, game_logs._cache):
        cache.clear()
    injuries._state.update(time=0, data={}, error=None)

    from app.main import app
    c = TestClient(app)
    c.auth = ("test", "test-password-123")
    return c


@pytest.fixture
def db_client(client):
    """Veritabanlı istemci. TEST_DATABASE_URL verilirse o PostgreSQL kullanılır (tablolar silinip yeniden kurulur),
    yoksa bellek içi SQLite."""
    from sqlalchemy import create_engine
    from sqlalchemy.pool import StaticPool

    from app.db import session as db
    from app.db.models import Base

    url = os.environ.get("TEST_DATABASE_URL")
    if url:
        engine = create_engine(url)
        Base.metadata.drop_all(engine)
    else:
        engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine)
    db.set_engine(engine)
    yield client
    db.set_engine(None)
    engine.dispose()


# ---------- Yayın (test_public.py, test_game_logs.py, test_votes.py) ----------
@pytest.fixture
def target(client, monkeypatch):
    """Yayın veritabanı (bellek içi SQLite) ve 123 numaralı ligi gönderen yayıncı (leagues ile değiştirilebilir)."""
    from sqlalchemy import create_engine
    from sqlalchemy.pool import StaticPool

    from app.db.models import Base
    from app.services import publish

    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine)
    monkeypatch.setattr(publish, "target_url", lambda: "sqlite://")
    leagues = ["123"]
    monkeypatch.setattr(publish, "target_leagues", lambda: leagues)
    featured = set()
    monkeypatch.setattr(publish, "featured_leagues", lambda: featured)
    publish.set_target_engine(engine)
    publish._state["history_at"] = 0
    publish._missing["count"].clear()
    publish._missing["skip_until"].clear()
    engine.leagues, engine.featured = leagues, featured
    yield engine
    publish.set_target_engine(None)
    engine.dispose()


@pytest.fixture
def go_public(target, monkeypatch):
    """Yayın moduna geçen fonksiyon: veri sadece yayın veritabanından, şifresiz istemci döner.
    Gerçekte yayıncı ve site ayrı makinelerde çalışır; testte önce gönderilir, sonra moda geçilir."""
    from app import security
    from app.db import session as db
    from app.services import public

    def enter():
        monkeypatch.setattr(public, "public_league_id", lambda: "123")
        monkeypatch.setattr(security, "public_league_id", lambda: "123")
        db.set_engine(target)
        public.clear_cache()
        from app.main import app
        return TestClient(app)  # şifre yok

    yield enter
    public.clear_cache()
    db.set_engine(None)
