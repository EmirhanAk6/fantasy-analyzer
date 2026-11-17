"""Yayın: bilgisayardaki panel veriyi gönderir (publish), buluttaki site sadece oradan okur (yayın modu)."""
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.pool import StaticPool


@pytest.fixture
def target(client, monkeypatch):
    """Yayın veritabanı (bellek içi SQLite) ve 123 numaralı ligi gönderen yayıncı."""
    from app.db.models import Base
    from app.services import publish

    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine)
    monkeypatch.setattr(publish, "target_url", lambda: "sqlite://")
    monkeypatch.setattr(publish, "target_league", lambda: "123")
    publish.set_target_engine(engine)
    publish._state["history_at"] = 0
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


def _publish():
    from app.services.publish import publish
    return publish()


def test_publish_sends_only_changes(target):
    res = _publish()
    assert res["errors"] == {}
    assert {"players", "rosters", "league", "matchups:current", "matchups:week:4", "meta"} <= set(res["sent"])
    # Geçmiş haftalar bir kez çekilir
    assert {f"matchups:week:{w}" for w in (1, 2, 3)} <= set(res["sent"])
    # Değişiklik yoksa hiçbir şey gönderilmez
    assert _publish()["sent"] == []


def test_public_mode_serves_published_league(client, go_public):
    live_players = client.get("/api/v1/players").json()
    _publish()
    c = go_public()

    assert c.get("/api/v1/config").json()["public"] is True
    assert c.get("/api/v1/config").json()["default_league_id"] == "123"
    assert c.get("/api/v1/leagues").json()["items"] == [{"id": "123", "name": "Lig", "my_team_id": None, "my_team_name": None}]

    players = c.get("/api/v1/players").json()
    assert players["total"] == live_players["total"]
    assert [p["PLAYER_ID"] for p in players["items"]] == [p["PLAYER_ID"] for p in live_players["items"]]
    assert c.get("/api/v1/players", params={"fantasy_team": "Team 1"}).json()["total"] == 6
    assert c.get("/api/v1/players/1001").json()["INJ_STATUS"] == "Out"

    teams = c.get("/api/v1/leagues/123/teams").json()
    assert len(teams["items"]) == 3
    assert c.get("/api/v1/leagues/123/matchups").json()["week"] == "4"
    assert c.get("/api/v1/leagues/123/matchups", params={"week": "2"}).json()["week"] == "2"
    assert c.get("/api/v1/leagues/123/matchups", params={"week": "9"}).status_code == 400


def test_public_mode_restrictions(go_public):
    _publish()
    c = go_public()
    # Başka lig yok
    assert c.get("/api/v1/leagues/999/teams").status_code == 404
    assert c.get("/api/v1/players", params={"league_id": "999"}).status_code == 404
    # Doküman kapalı, sadece okuma
    assert c.get("/api/docs").status_code == 404
    assert c.post("/api/v1/players").status_code == 405
    # Geçmiş gönderilmediyse 503 (arayüz grafiği gizler)
    assert c.get("/api/v1/players/1001/history").status_code == 503


def test_public_mode_before_first_publish(go_public):
    c = go_public()
    # Önbellekte "yok" olarak duran kayıt da her seferinde 503 vermeli
    for url in ("/api/v1/players", "/api/v1/leagues/123/teams", "/api/v1/leagues/123/teams", "/api/v1/leagues/123/matchups"):
        r = c.get(url)
        assert r.status_code == 503 and "yayınlanmadı" in r.json()["detail"], url


def test_public_history(db_client, go_public):
    from app.services.history import record_snapshot

    record_snapshot()
    _publish()
    public_client = go_public()
    h = public_client.get("/api/v1/players/1001/history").json()
    assert h["name"] == "Player1 Name" and len(h["items"]) == 1
    assert public_client.get("/api/v1/players/1001/injuries").json()["items"][0]["status"] == "Out"
    assert public_client.get("/api/v1/players/9999/history").status_code == 404
