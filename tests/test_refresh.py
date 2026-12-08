"""Sitedeki "Güncelle" düğmesi: site isteği yazar, bilgisayardaki yayıncı Yahoo'dan yeniden okur."""
import copy
from datetime import datetime, timedelta, timezone

import pytest
from conftest import ROSTERS
from sqlalchemy import update
from sqlalchemy.orm import Session
from test_public import _publish

URL = "/api/v1/leagues/123/refresh"


@pytest.fixture
def as_publisher(monkeypatch):
    """Yayıncıyı çalıştırır. test_public'tekinden farkı: sitenin önbelleği silinmez (gerçekte ayrı süreçler)."""
    from app.services import public

    def run(fn):
        saved = public.public_league_id
        monkeypatch.setattr(public, "public_league_id", lambda: "")
        try:
            return fn()
        finally:
            monkeypatch.setattr(public, "public_league_id", saved)
    return run


def _age(engine, minutes=10):
    """Lig son olarak `minutes` dakika önce güncellenmiş gibi."""
    from app.db.models import LeagueRefresh
    old = datetime.now(timezone.utc) - timedelta(minutes=minutes)
    with Session(engine) as s:
        s.execute(update(LeagueRefresh).values(refreshed_at=old, finished_at=old))
        s.commit()


def _teams(c):
    return sorted(t["TEAM"] for t in c.get("/api/v1/leagues/123/teams").json()["items"])


def test_refresh_rereads_yahoo_and_site_shows_it_at_once(go_public, target, monkeypatch, as_publisher):
    from app.services import publish
    from app.sources import yahoo_web

    _publish()  # yayıncının kadro önbelleği (5 dk) artık dolu
    c = go_public()
    assert _teams(c) == ["Team 0", "Team 1", "Team 2"]  # sitenin önbelleği (60 sn) de dolu
    s = c.get(URL).json()
    assert s["status"] == "idle" and s["refreshed_at"] and 0 < s["retry_in"] <= 120

    _age(target)
    before = c.get(URL).json()
    assert before["retry_in"] == 0
    assert c.post(URL).json()["status"] == "pending"
    assert c.post(URL).json()["status"] == "pending"

    monkeypatch.setattr(yahoo_web, "league_rosters", lambda lid: {"Yeni Takım": copy.deepcopy(ROSTERS["Team 0"])})
    assert as_publisher(publish.process_refreshes) == [("123", True)]
    assert as_publisher(publish.process_refreshes) == []

    after = c.get(URL).json()
    assert after["status"] == "idle" and after["error"] is None and after["refreshed_at"] > before["refreshed_at"]
    assert _teams(c) == ["Yeni Takım"]


def test_cooldown_does_not_queue(go_public, target, as_publisher):
    from app.services import publish

    _publish()
    c = go_public()
    r = c.post(URL)
    assert r.status_code == 200 and r.json()["status"] == "idle" and r.json()["retry_in"] > 0
    assert as_publisher(publish.process_refreshes) == []


@pytest.mark.parametrize("fallback", [False, True])
def test_yahoo_failure_keeps_old_data(go_public, target, monkeypatch, as_publisher, fallback):
    """Yahoo okunamazsa (yedek dosya olsa da) "güncellendi" denmez, yayındaki veri değişmez."""
    import json

    from app.services import publish, rosters
    from app.sources import yahoo_web

    _publish()
    c = go_public()
    _age(target)
    before = c.get(URL).json()["refreshed_at"]
    c.post(URL)

    def login(lid):
        raise yahoo_web.LoginRequired("gizli ayrıntı")

    monkeypatch.setattr(yahoo_web, "league_rosters", login)
    if fallback:
        rosters.LEAGUE_ROSTERS_FILE.write_text(json.dumps({"Eski Takım": ["Player1 Name"]}))
    assert as_publisher(publish.process_refreshes) == [("123", False)]
    s = c.get(URL).json()
    assert s["status"] == "error" and "gizli" not in s["error"]
    assert s["refreshed_at"] == before and s["retry_in"] > 0
    assert _teams(c) == ["Team 0", "Team 1", "Team 2"]


def test_partial_refresh_reports_matchups(go_public, target, monkeypatch, as_publisher):
    from app.services import publish
    from app.sources import yahoo_web

    _publish()
    c = go_public()
    _age(target)
    c.post(URL)

    def fail(lid, week=None):
        raise RuntimeError("tablo yok")

    monkeypatch.setattr(yahoo_web, "scoreboard", fail)
    assert as_publisher(publish.process_refreshes) == [("123", True)]
    s = c.get(URL).json()
    assert s["status"] == "idle" and "eşleşmeler" in s["error"]
    assert c.get("/api/v1/leagues/123/matchups").json()["week"] == "4"


def test_featured_flag_survives_refresh(go_public, target, as_publisher):
    from app.services import publish

    target.featured.add("123")
    _publish()
    c = go_public()
    _age(target)
    c.post(URL)
    as_publisher(publish.process_refreshes)
    assert c.get("/api/v1/leagues/123").json()["featured"] is True


def test_publisher_online(go_public, target):
    from app.db import refreshes
    from app.db.models import PublisherStatus

    _publish()
    c = go_public()
    assert c.get(URL).json()["publisher_online"] is False
    refreshes.beat(target)
    refreshes.beat(target)
    assert c.get(URL).json()["publisher_online"] is True
    with Session(target) as s:
        s.execute(update(PublisherStatus).values(seen_at=datetime.now(timezone.utc) - timedelta(minutes=5)))
        s.commit()
    assert c.get(URL).json()["publisher_online"] is False


def test_limits_and_access(client, go_public, target, monkeypatch):
    from app.services import public

    assert client.post(URL).status_code == 404  # panelde yok
    target.leagues.append("456")
    _publish()
    c = go_public()
    assert c.post("/api/v1/leagues/999/refresh").status_code == 404
    assert c.post("/api/v1/leagues/abc/refresh").status_code == 405
    _age(target)
    monkeypatch.setattr(public, "REFRESH_PER_IP_HOUR", 1)
    assert c.post(URL).status_code == 200
    assert c.post("/api/v1/leagues/456/refresh").status_code == 429
    monkeypatch.setattr(public, "REFRESH_PER_IP_HOUR", 30)
    monkeypatch.setattr(public, "REFRESH_MAX_PENDING", 1)
    assert c.post("/api/v1/leagues/456/refresh").status_code == 429


def test_league_without_refresh_record(go_public, target, as_publisher):
    """Düğmeden önce yayına girmiş, yeni yayıncının henüz göndermediği lig: kaydı yok ama durum okunur, güncellenebilir."""
    from app.db import refreshes
    from app.services import publish

    _publish()
    refreshes.delete(target, "123")
    c = go_public()
    r = c.get(URL)
    assert r.status_code == 200, r.text
    s = r.json()
    assert s["status"] == "idle" and s["retry_in"] == 0 and s["refreshed_at"]  # zaman yayın kaydından
    r = c.post(URL)
    assert r.status_code == 200 and r.json()["status"] == "pending"
    assert as_publisher(publish.process_refreshes) == [("123", True)]
    assert c.get(URL).json()["status"] == "idle"
