"""Yayın: bilgisayardaki panel veriyi gönderir (publish), buluttaki site sadece oradan okur (yayın modu)."""


def _publish():
    from app.services.publish import publish
    return publish()


def test_publish_sends_only_changes(target):
    from app.config import PUBLISH_SHARED_ID

    res = _publish()
    assert res["errors"] == {}
    # Oyuncu tablosu liglerden bağımsız, bir kez gönderilir
    assert {"players", "meta"} <= set(res["sent"][PUBLISH_SHARED_ID])
    assert {"rosters", "roster_slots", "league", "matchups:current", "matchups:week:4", "meta"} <= set(res["sent"]["123"])
    assert "players" not in res["sent"]["123"]
    # Geçmiş haftalar bir kez, kesin sonuç işaretiyle çekilir
    assert {f"matchups:week:{w}" for w in (1, 2, 3)} <= set(res["sent"]["123"])
    assert {f"matchups:final:{w}" for w in (1, 2, 3)} <= set(res["sent"]["123"])
    assert "matchups:final:4" not in res["sent"]["123"]
    # Değişiklik yoksa hiçbir şey gönderilmez
    assert all(sent == [] for sent in _publish()["sent"].values())


def test_finished_week_is_replaced_with_final_result(target, monkeypatch):
    """Hafta sürerken gönderilen son durum (son günün maçları eksik) hafta bitince kesin sonuçla değiştirilir."""
    import copy

    from conftest import SCOREBOARD
    from app.db import published
    from app.services import matchups
    from app.sources import yahoo_web

    _publish()  # 4. hafta sürüyor
    live, _ = published.read(target, "123", "matchups:week:4")
    assert live["source"] != "final"

    def page(lid, week=None):  # artık 5. hafta; 4. haftanın sayfası kesin sonucu verir
        return copy.deepcopy(SCOREBOARD) | {"week": week or "5", "source": "final" if week == "4" else "yahoo_web"}

    monkeypatch.setattr(yahoo_web, "scoreboard", page)
    matchups._cache.clear()
    res = _publish()
    assert {"matchups:week:4", "matchups:final:4", "matchups:week:5"} <= set(res["sent"]["123"])
    assert not {f"matchups:week:{w}" for w in (1, 2, 3)} & set(res["sent"]["123"])
    final, _ = published.read(target, "123", "matchups:week:4")
    assert final["source"] == "final"
    # Kesinleşen hafta bir daha çekilmez
    assert "matchups:week:4" not in _publish()["sent"]["123"]


def test_public_mode_serves_published_league(client, go_public):
    live_players = client.get("/api/v1/players").json()
    _publish()
    c = go_public()

    assert c.get("/api/v1/config").json()["public"] is True
    # Yayıncının ligi öne çıkarılmadıkça sitede listelenmez, ID'si de verilmez
    assert c.get("/api/v1/config").json()["default_league_id"] is None
    assert c.get("/api/v1/leagues").json()["items"] == []
    assert c.get("/api/v1/leagues/123").json() == {"id": "123", "name": "Lig", "my_team_id": None, "my_team_name": None, "featured": False}

    players = c.get("/api/v1/players").json()
    assert players["total"] == live_players["total"]
    # Kadro yerleri yayıncının gönderdiği kayıttan (yayında Yahoo'ya gidilmez)
    assert players["roster_slots"] == live_players["roster_slots"] and players["roster_slots"]["active"] == 13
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
    assert c.put("/api/v1/league-requests").status_code == 405
    assert c.post("/api/v1/league-requests/123").status_code == 405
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


def test_public_mode_multiple_leagues(client, go_public, target, monkeypatch):
    """Birden fazla lig: hepsi menüde, her biri kendi kadrosuyla; üyesi olunmayan ligin adı lig sayfasından."""
    import copy

    from conftest import ROSTERS
    from app.sources import yahoo_web

    other = {"Other A": copy.deepcopy(ROSTERS["Team 2"]), "Other B": copy.deepcopy(ROSTERS["Team 0"])}
    monkeypatch.setattr(yahoo_web, "league_rosters", lambda lid: copy.deepcopy(other if lid == "456" else ROSTERS))
    target.leagues.append("456")
    target.featured.add("456")  # sadece 456 öne çıkan; 123 (yayıncının ligi) listelenmez ama ID ile açılır
    res = _publish()
    assert res["errors"] == {} and "rosters" in res["sent"]["456"]

    c = go_public()
    assert c.get("/api/v1/leagues").json()["items"] == [
        {"id": "456", "name": "Arkadaş Ligi 456", "my_team_id": None, "my_team_name": None, "featured": True},
    ]
    assert c.get("/api/v1/leagues/123").json()["featured"] is False
    teams = c.get("/api/v1/leagues/456/teams").json()["items"]
    assert sorted(t["TEAM"] for t in teams) == ["Other A", "Other B"]
    assert c.get("/api/v1/players", params={"league_id": "456", "fantasy_team": "Other A"}).json()["total"] == 6
    assert c.get("/api/v1/players", params={"fantasy_team": "Team 1"}).json()["total"] == 6  # varsayılan lig
    assert c.get("/api/v1/leagues/456/matchups").json()["week"] == "4"
    assert c.get("/api/v1/leagues/999/teams").status_code == 404


def test_remove_league(go_public, target):
    from app.services import publish

    target.leagues.append("456")
    target.featured.add("456")
    _publish()
    assert publish.remove_league("456") > 0
    c = go_public()
    assert c.get("/api/v1/leagues").json()["items"] == []
    assert c.get("/api/v1/leagues/456/teams").status_code == 404


def test_public_mode_reads_old_single_league_layout(client, go_public, target):
    """Eski yayıncı oyuncu tablosunu varsayılan ligin altına yazıyordu; yeni site onu da okur."""
    from app.db import published
    from app.services.publish import build_payloads, build_shared_payloads

    shared, _ = build_shared_payloads()
    league, _ = build_payloads("123")
    published.write(target, "123", shared | league)
    c = go_public()
    assert c.get("/api/v1/players").json()["total"] == client.get("/api/v1/players").json()["total"]


def test_parse_league_name():
    from app.sources.yahoo_web import parse_league_name

    assert parse_league_name("<title>DÜZGÜN LİG | Yahoo Fantasy Basketball</title>") == "DÜZGÜN LİG"
    assert parse_league_name("<title>Yahoo Fantasy Basketball</title>") is None
    assert parse_league_name("<html></html>") is None


# ---------- Ziyaretçinin ID ile açtığı ligler ----------
def _as_publisher(monkeypatch, fn):
    """Yayıncıyı (bilgisayardaki panel) çalıştırır: o an yayın modu kapalı, Yahoo sahtesi kullanılır."""
    from app.services import public

    saved = public.public_league_id
    monkeypatch.setattr(public, "public_league_id", lambda: "")
    try:
        return fn()
    finally:
        monkeypatch.setattr(public, "public_league_id", saved)
        public.clear_cache()


def test_visitor_opens_public_league(go_public, target, monkeypatch):
    import copy

    from conftest import ROSTERS
    from app.services import publish
    from app.sources import yahoo_web

    _publish()
    c = go_public()
    assert c.get("/api/v1/leagues/777").status_code == 404
    assert c.get("/api/v1/league-requests/777").json()["status"] == "none"

    r = c.post("/api/v1/league-requests", json={"league_id": "777"}).json()
    assert r["status"] == "pending" and r["queue"] == 1
    assert c.post("/api/v1/league-requests", json={"league_id": "777"}).json()["queue"] == 1  # tekrar istek kopya açmaz

    other = {"Public A": copy.deepcopy(ROSTERS["Team 1"]), "Public B": copy.deepcopy(ROSTERS["Team 2"])}
    monkeypatch.setattr(yahoo_web, "league_rosters", lambda lid: copy.deepcopy(other if lid == "777" else ROSTERS))
    assert _as_publisher(monkeypatch, publish.process_requests) == [("777", "ready")]

    assert c.get("/api/v1/league-requests/777").json()["status"] == "ready"
    lg = c.get("/api/v1/leagues/777").json()
    assert lg["name"] == "Arkadaş Ligi 777" and lg["featured"] is False
    # Ziyaretçinin açtığı lig menüde herkese listelenmez
    assert c.get("/api/v1/leagues").json()["items"] == []
    assert sorted(t["TEAM"] for t in c.get("/api/v1/leagues/777/teams").json()["items"]) == ["Public A", "Public B"]
    assert c.get("/api/v1/players", params={"league_id": "777", "fantasy_team": "Public A"}).json()["total"] == 6

    # Son günlerde açılan lig 15 dk'lık gönderimde güncellenir
    res = _as_publisher(monkeypatch, _publish)
    assert "777" in res["sent"]


def test_visitor_private_league_fails(go_public, target, monkeypatch):
    from app.services import publish
    from app.sources import yahoo_web

    c = go_public()
    c.post("/api/v1/league-requests", json={"league_id": "888"})

    def private(lid):
        raise RuntimeError("Ligde takım bulunamadı.")

    monkeypatch.setattr(yahoo_web, "league_rosters", private)
    assert _as_publisher(monkeypatch, publish.process_requests) == [("888", "error")]
    r = c.get("/api/v1/league-requests/888").json()
    assert r["status"] == "error" and "özel" in r["error"]
    assert c.get("/api/v1/leagues/888/teams").status_code == 404


def test_get_html_raises_not_found_on_404():
    import pytest

    from app.sources import yahoo_web

    class Resp:
        url, status_code, text = "https://basketball.fantasysports.yahoo.com/nba/220", 404, ""

    class Session:
        def get(self, url, timeout):
            return Resp()

    with pytest.raises(yahoo_web.NotFound):
        yahoo_web.get_html(Session(), Resp.url)


def test_missing_requested_league_is_removed(go_public, target, monkeypatch):
    from app.services import matchups, publish
    from app.sources import yahoo_web

    _publish()
    c = go_public()
    c.post("/api/v1/league-requests", json={"league_id": "220"})
    assert _as_publisher(monkeypatch, publish.process_requests) == [("220", "ready")]
    assert c.get("/api/v1/leagues/220").status_code == 200

    # Lig Yahoo'da artık yok: eşleşmeler 404, lig sayfası da 404
    def gone(lid, week=None):
        if lid == "220":
            raise yahoo_web.NotFound("404 Not Found")
        return {"week": "4", "matchups": [], "source": "yahoo_web"}

    monkeypatch.setattr(yahoo_web, "scoreboard", gone)
    monkeypatch.setattr(yahoo_web, "league_exists", lambda lid: lid != "220")
    matchups.forget("220")  # istek işlenirken okunan eşleşmeler önbellekte

    res = _as_publisher(monkeypatch, _publish)
    assert "matchups" in res["errors"]["220"]
    assert c.get("/api/v1/leagues/220").status_code == 200  # tek 404 bir şey değiştirmez (geçici olabilir)

    matchups.forget("220")
    _as_publisher(monkeypatch, _publish)
    assert c.get("/api/v1/leagues/220").status_code == 404
    r = c.get("/api/v1/league-requests/220").json()
    assert r["status"] == "error" and "bulunamadı" in r["error"]
    assert "220" not in _as_publisher(monkeypatch, _publish)["sent"]  # artık gönderilmez


def test_missing_own_league_is_skipped(target, monkeypatch):
    from app.services import publish
    from app.sources import yahoo_web

    target.leagues.append("999")

    def gone(lid, week=None):
        raise yahoo_web.NotFound("404 Not Found")

    monkeypatch.setattr(yahoo_web, "scoreboard", gone)
    monkeypatch.setattr(yahoo_web, "league_exists", lambda lid: lid != "999")
    assert "999" in _publish()["errors"]
    assert "999" in _publish()["errors"]  # ikinci kez bulunamadı → bir gün atlanır
    res = _publish()
    assert "999" not in res["sent"] and "999" not in res["errors"]
    assert "123" in res["sent"]


def test_one_off_404_resets_when_league_exists(target, monkeypatch):
    from app.services import publish
    from app.sources import yahoo_web

    calls = {"n": 0}

    def flaky(lid):
        calls["n"] += 1
        return calls["n"] != 1  # ilk kontrolde 404, sonra açılıyor

    def gone(lid, week=None):
        raise yahoo_web.NotFound("404 Not Found")

    monkeypatch.setattr(yahoo_web, "scoreboard", gone)
    monkeypatch.setattr(yahoo_web, "league_exists", flaky)
    _publish()
    assert publish._missing["count"] == {"123": 1}
    _publish()
    assert publish._missing["count"] == {} and publish._missing["skip_until"] == {}


def test_visitor_request_waits_when_yahoo_login_missing(go_public, target, monkeypatch):
    from app.services import publish
    from app.sources import yahoo_web

    c = go_public()
    c.post("/api/v1/league-requests", json={"league_id": "555"})

    def login(lid):
        raise yahoo_web.LoginRequired("giriş yok")

    monkeypatch.setattr(yahoo_web, "league_rosters", login)
    assert _as_publisher(monkeypatch, publish.process_requests) == []
    assert c.get("/api/v1/league-requests/555").json()["status"] == "pending"


def test_visitor_request_limits(go_public, monkeypatch):
    from app.services import public

    c = go_public()
    assert c.post("/api/v1/league-requests", json={"league_id": "abc"}).status_code == 422
    assert c.post("/api/v1/league-requests", json={"league_id": "123"}).json()["status"] == "ready"  # yayındaki lig
    monkeypatch.setattr(public, "REQUEST_PER_IP_HOUR", 2)
    assert c.post("/api/v1/league-requests", json={"league_id": "1"}).status_code == 200
    assert c.post("/api/v1/league-requests", json={"league_id": "2"}).status_code == 200
    assert c.post("/api/v1/league-requests", json={"league_id": "3"}).status_code == 429
    assert c.post("/api/v1/league-requests", json={"league_id": "1"}).status_code == 200  # var olan istek sınırı harcamaz


def test_league_requests_only_in_public_mode(client):
    assert client.post("/api/v1/league-requests", json={"league_id": "1"}).status_code == 404
    assert client.get("/api/v1/leagues/123").json()["name"] == "Lig"
    assert client.get("/api/v1/leagues/999").json()["name"] == "Lig 999"


def test_visitor_league_gets_roster_slots(go_public, target, monkeypatch):
    """Ziyaretçinin açtığı ligin kadro yerleri de yayına gider ve sitede görünür."""
    from app.services import publish

    _publish()
    c = go_public()
    c.post("/api/v1/league-requests", json={"league_id": "777"})
    assert _as_publisher(monkeypatch, publish.process_requests) == [("777", "ready")]
    slots = c.get("/api/v1/players", params={"league_id": "777"}).json()["roster_slots"]
    assert slots and slots["active"] == 13 and slots["il"] == 3


def test_past_weeks_fetched_once_in_batches(target, monkeypatch):
    """Geçmiş haftalar bir kez çekilip saklanır; turda lig başına en fazla PAST_WEEKS_PER_RUN hafta,
    okunamayan haftada o lig için durulur (Yahoo'yu yormamak için)."""
    import copy

    from conftest import SCOREBOARD
    from app.services import matchups, publish
    from app.sources import yahoo_web

    calls, broken = [], set()

    def page(lid, week=None):
        if week:
            calls.append(week)
            if week in broken:
                raise RuntimeError("Ligde takım bulunamadı")
        return copy.deepcopy(SCOREBOARD) | {"week": week or "8"}

    monkeypatch.setattr(yahoo_web, "scoreboard", page)
    monkeypatch.setattr(publish, "PAST_WEEKS_PER_RUN", 3)

    def run():
        calls.clear()
        matchups._cache.clear()
        return _publish()

    broken.add("2")
    res = run()
    assert calls == ["1", "2"]  # 2. hafta okunamadı → 3..7 bu turda denenmez
    assert "matchups:final:1" in res["sent"]["123"] and "matchups:final:2" not in res["sent"]["123"]

    broken.clear()
    run()
    assert calls == ["2", "3", "4"]  # 1. hafta saklı, bir daha çekilmez; turda en fazla 3
    run()
    assert calls == ["5", "6", "7"]
    run()
    assert calls == []  # hepsi saklı: geçmiş haftalar artık hiç çekilmez
