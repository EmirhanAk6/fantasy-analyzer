def test_auth_required(client):
    client.auth = None
    assert client.get("/api/v1/health").status_code == 401


def test_index_serves_frontend_build(client, monkeypatch, tmp_path):
    import app.main as main

    monkeypatch.setattr(main, "FRONTEND_DIST", tmp_path)
    r = client.get("/")
    assert r.status_code == 503 and "derlenmemiş" in r.text  # henüz build yok
    (tmp_path / "index.html").write_text("<div id=root></div>")
    assert client.get("/").text == "<div id=root></div>"


def test_home_screen_icons(client, monkeypatch, tmp_path):
    """iOS ana ekran simgesi ve manifest kökten sunulur; listede olmayan dosya sunulmaz."""
    import app.main as main

    monkeypatch.setattr(main, "FRONTEND_DIST", tmp_path)
    assert client.get("/apple-touch-icon.png").status_code == 404  # build yok
    (tmp_path / "apple-touch-icon.png").write_bytes(b"\x89PNG")
    (tmp_path / "secret.txt").write_text("x")
    for path in ("/apple-touch-icon.png", "/apple-touch-icon-precomposed.png"):
        r = client.get(path)
        assert r.status_code == 200 and r.headers["content-type"] == "image/png"
    assert client.get("/secret.txt").status_code == 404


def test_local_files_not_served(client):
    for path in ("/.env", "/yahoo_cookies.json", "/assets/../.env", "/index.html"):
        assert client.get(path).status_code in (404, 400)


def test_csp(client):
    csp = client.get("/api/v1/health").headers["content-security-policy"]
    directives = {d.split()[0]: d for d in csp.split("; ")}
    assert directives["script-src"] == "script-src 'self'"
    # Dış adres sadece oyuncu fotoğrafları için, sadece img-src'de
    assert "https://cdn.nba.com" in directives["img-src"]
    assert all("cdn" not in d for k, d in directives.items() if k != "img-src")
    assert "cdn.jsdelivr.net" in client.get("/api/docs").headers["content-security-policy"]


def test_health_and_config(client):
    assert client.get("/api/v1/health").json()["status"] == "ok"
    cfg = client.get("/api/v1/config").json()
    assert cfg["default_league_id"] == "123"
    assert "TOTAL_Z" not in cfg["categories"] and "PTS" in cfg["categories"]


def test_players_list(client):
    r = client.get("/api/v1/players", params={"limit": 5, "sort": "PTS"})
    body = r.json()
    assert r.status_code == 200
    assert body["count"] == 5 and body["total"] >= 5
    pts = [p["PTS"] for p in body["items"]]
    assert pts == sorted(pts, reverse=True)
    assert "PTS_ROS" in body["items"][0]  # hesaplanan ek sütunlar da döner


def test_players_positions(client):
    items = client.get("/api/v1/players", params={"limit": 100}).json()["items"]
    pos = {p["PLAYER_ID"]: p["POSITION"] for p in items}
    assert pos[1000] == "G"
    assert pos[1001] == "F-C" #1001'in pozisyonunu kontrol et
    assert pos[1005] == "-" #sahte tabloda olmayan 1005'in "-" olduğunu kontrol et


def test_positions_source_error(client, monkeypatch):
    from app.sources import nba_stats

    def broken(season):
        raise RuntimeError("NBA kapalı")

    monkeypatch.setattr(nba_stats, "player_positions", broken)
    r = client.get("/api/v1/players", params={"limit": 100})
    assert r.status_code == 200 # panel çökmemeli -> durum kodu 200 olmalı
    items = r.json()["items"]
    assert all(p["POSITION"] == "-" for p in items) #tüm oyuncuların POSITION değeri "-" olmalı (ipucu: all(...))


def test_players_filters(client):
    team0 = client.get("/api/v1/players", params={"fantasy_team": "Team 0"}).json()
    names = {p["PLAYER_NAME"] for p in team0["items"]}
    # Yahoo kısaltması ve Jr. eki eşleşmeli
    assert "Yanic Konan Niederhäuser" in names
    fa = client.get("/api/v1/players", params={"free_agents": True}).json()
    assert all(p["FANTASY_TEAM"] == "Free Agent" for p in fa["items"])
    assert client.get("/api/v1/players", params={"sort": "YOK"}).status_code == 400


def test_player_detail(client):
    p = client.get("/api/v1/players/1001").json()
    assert p["PLAYER_NAME"] == "Player1 Name" and p["INJ_STATUS"] == "Out"
    assert client.get("/api/v1/players/1").status_code == 404


def test_league_endpoints(client):
    assert client.get("/api/v1/leagues").json()["items"][0]["id"] == "123"
    rosters = client.get("/api/v1/leagues/123/rosters").json()
    assert rosters["source"] == "yahoo_web" and len(rosters["items"]) == 3

    teams = client.get("/api/v1/leagues/123/teams").json()
    assert teams["unmatched"] == ["Ghost Player (Team 0)"]
    team0 = next(t for t in teams["items"] if t["TEAM"] == "Team 0")
    # Dönüş tarihi olmayan sakat oyuncu null döner (pandas 3'te NaN hatası olmamalı)
    p2 = next(i for i in team0["INJURED"] if i["name"] == "Player2 Name")
    assert p2["status"] == "Day-To-Day" and p2["return"] is None and p2["excluded"] is False
    assert 1 <= team0["PTS_RANK"] <= 3
    # Kategori sırası gösterilen değere göre: yüksek değer iyi, TOV'da düşük değer iyi
    for c in ["PTS", "REB", "AST", "STL", "BLK", "FG3M", "FG_PCT", "FT_PCT", "TOV"]:
        lower_better = c == "TOV"
        for a in teams["items"]:
            for b in teams["items"]:
                if (a[c] < b[c]) if lower_better else (a[c] > b[c]):
                    assert a[f"{c}_RANK"] < b[f"{c}_RANK"], c

    m = client.get("/api/v1/leagues/123/matchups", params={"week": 3}).json()
    assert m["week"] == "3" and m["items"][0]["teams"][0]["wins"] == 1
    assert client.get("/api/v1/leagues/abc/teams").status_code == 422


def test_long_injury_excluded_from_averages(client):
    """3 maçtan fazla kaçıracak oyuncu (Player1, dönüş 2099) ortalama, Z ve ROS toplamına katılmaz (varsayılan kural)."""
    players = {p["PLAYER_NAME"]: p for p in client.get("/api/v1/players", params={"fantasy_team": "Team 0", "min_minutes": 0}).json()["items"]}
    team0 = next(t for t in client.get("/api/v1/leagues/123/teams").json()["items"] if t["TEAM"] == "Team 0")
    kept = [p for n, p in players.items() if n != "Player1 Name"]
    assert team0["PLAYERS"] == len(kept)
    assert team0["PTS"] == round(sum(p["PTS"] for p in kept), 1)
    assert next(i for i in team0["INJURED"] if i["name"] == "Player1 Name")["excluded"] is True
    # Kalan sezon: katılan oyuncuların ROS toplamı + sırası
    assert team0["PTS_ROS"] == round(sum(p["PTS_ROS"] for p in kept), 0)
    assert team0["GP_ROS"] == round(sum(p["GP_ROS"] for p in kept), 0)
    assert 1 <= team0["PTS_ROS_RANK"] <= 3 and 0 <= team0["FG_PCT_ROS"] <= 1


def test_short_injury_counted_in_averages(client):
    """3 maç veya daha az kaçıracak 'Out' oyuncu ortalama/Z'ye katılır; eski exclude_injured parametresi etkisizdir."""
    from app.services import teams
    import pandas as pd
    df = pd.DataFrame([
        {"PLAYER_NAME": "Kisa", "FANTASY_TEAM": "T", "INJ_STATUS": "Out", "INJ_RETURN": None, "GP_MISSED_INJ": 0.5, "PTS": 10, "PTS_Z": 1, "TOTAL_Z": 1},
        {"PLAYER_NAME": "Uzun", "FANTASY_TEAM": "T", "INJ_STATUS": "Out", "INJ_RETURN": None, "GP_MISSED_INJ": 10, "PTS": 20, "PTS_Z": 2, "TOTAL_Z": 2},
    ])
    row = teams.team_summaries(df, {"T": {}}, cats=["PTS"])[0]
    assert [row["PLAYERS"], row["PTS"]] == [1, 10.0]
    assert {i["name"]: i["excluded"] for i in row["INJURED"]} == {"Kisa": False, "Uzun": True}
    a = client.get("/api/v1/leagues/123/teams").json()["items"]
    b = client.get("/api/v1/leagues/123/teams", params={"exclude_injured": True}).json()["items"]
    assert a == b


def test_docs_available(client):
    assert client.get("/api/openapi.json").json()["info"]["title"] == "Fantazi Panel API"
