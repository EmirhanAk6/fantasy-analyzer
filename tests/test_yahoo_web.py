"""Yahoo ana sayfasından lig ve takım adı ayrıştırma."""
from app.sources import yahoo_web

HOME = """
<a href="/nba/111">DÜZGÜN LİG</a>
<a href="/nba/111/5">My Team</a>
<a href="/nba/111/5"><img src="logo.png"></a>
<a href="/nba/222/3">Kara Şimşekler</a>
<a href="/nba/222">İkinci Lig</a>
"""

LEAGUE_111 = """
<title>DÜZGÜN LİG | Yahoo Fantasy Basketball</title>
<table><tr><td>1</td><td><a href="/nba/111/2">Başka Takım</a></td><td>5-1</td></tr>
<tr><td>2</td><td><a href="/nba/111/5">Emirhan'ın Takımı</a></td><td>4-2</td></tr></table>
"""


def test_generic_team_text_is_not_used_as_name():
    leagues = {lg["id"]: lg for lg in yahoo_web.parse_my_leagues(HOME)}
    assert leagues["111"]["my_team_id"] == "5"
    assert leagues["111"]["my_team_name"] is None
    assert leagues["222"]["my_team_name"] == "Kara Şimşekler"
    assert leagues["222"]["name"] == "İkinci Lig"


def test_my_leagues_fills_team_name_from_league_page(monkeypatch):
    pages = {f"{yahoo_web.BASE}/nba": HOME, f"{yahoo_web.BASE}/nba/111": LEAGUE_111}
    called = []

    def fake_get(s, url):
        called.append(url)
        return pages[url]

    monkeypatch.setattr(yahoo_web, "session", lambda: None)
    monkeypatch.setattr(yahoo_web, "get_html", fake_get)
    leagues = {lg["id"]: lg for lg in yahoo_web.my_leagues()}
    assert leagues["111"]["my_team_name"] == "Emirhan'ın Takımı"
    assert leagues["222"]["my_team_name"] == "Kara Şimşekler"
    assert f"{yahoo_web.BASE}/nba/222" not in called


def test_league_page_error_keeps_name_empty(monkeypatch):
    def fake_get(s, url):
        if url.endswith("/nba"):
            return HOME
        raise yahoo_web.NotFound("404")

    monkeypatch.setattr(yahoo_web, "session", lambda: None)
    monkeypatch.setattr(yahoo_web, "get_html", fake_get)
    leagues = {lg["id"]: lg for lg in yahoo_web.my_leagues()}
    assert leagues["111"]["my_team_name"] is None
