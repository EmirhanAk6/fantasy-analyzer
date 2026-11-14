from datetime import date


def _snapshot():
    from app.services.history import record_snapshot
    return record_snapshot()


def test_history_endpoints_need_database(client):
    assert client.get("/api/v1/players/1001/history").status_code == 503
    assert client.get("/api/v1/health").json()["database"]["configured"] is False


def test_snapshot_and_history(db_client):
    res = _snapshot()
    assert res["errors"] == {}
    assert res["players"] == 40 and res["injuries"] == 2
    assert res["leagues"]["123"]["teams"] == 3 and res["leagues"]["123"]["matchups"] == 1
    # Aynı gün tekrar: kayıtlar çoğalmaz, güncellenir
    assert _snapshot()["errors"] == {}

    h = db_client.get("/api/v1/players/1001/history").json()
    assert h["name"] == "Player1 Name" and len(h["items"]) == 1
    assert h["items"][0]["date"] == date.today().isoformat() and h["items"][0]["TOTAL_Z"] is not None

    inj = db_client.get("/api/v1/players/1001/injuries").json()["items"]
    assert inj[0]["status"] == "Out" and inj[0]["return_date"] == "2099-01-01"

    lh = db_client.get("/api/v1/leagues/123/history").json()["items"]
    assert len(lh) == 3 and {t["team"] for t in lh} == {"Team 0", "Team 1", "Team 2"}
    assert all(t["TOTAL_Z"] is not None for t in lh)

    mh = db_client.get("/api/v1/leagues/123/matchups/history").json()["items"]
    assert mh[0]["week"] == "4" and len(mh[0]["matchups"]) == 1

    health = db_client.get("/api/v1/health").json()["database"]
    assert health["available"] and health["last_snapshot"] == date.today().isoformat()

    assert db_client.get("/api/v1/players/9999/history").status_code == 404


def test_rosters_fall_back_to_database(db_client, monkeypatch):
    _snapshot()
    from app.services import rosters
    from app.sources import yahoo_web

    def fail(lid):
        raise RuntimeError("Yahoo oturumu kapanmış.")

    monkeypatch.setattr(yahoo_web, "league_rosters", fail)
    rosters._cache.clear()
    teams = db_client.get("/api/v1/leagues/123/teams").json()
    assert teams["source"] == "database" and len(teams["items"]) == 3
