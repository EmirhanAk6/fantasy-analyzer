"""Yahoo ana sayfasından lig ve takım adı ayrıştırma."""
from app.sources import yahoo_redzone, yahoo_web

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


LEAGUE_PAGE = """
<nav><a href="/nba/37808/1">My Team</a></nav>
<table>
<tr><td>1</td><td><a href="/nba/37808/1">Gerçek Ad</a></td><td>5-2-0</td></tr>
<tr><td>2</td><td><a href="/nba/37808/2">Reis</a></td><td>4-3-0</td></tr>
</table>
"""


def _league_page(monkeypatch, page, redzone):
    monkeypatch.setattr(yahoo_web, "session", lambda: None)
    monkeypatch.setattr(yahoo_web, "get_html", lambda s, url: page if url.endswith("/37808") else "")
    monkeypatch.setattr(yahoo_redzone, "fetch", redzone)


def _no_redzone(*args):
    raise RuntimeError("redzone kapalı")


def test_rosters_skip_my_team_menu_link(monkeypatch):
    _league_page(monkeypatch, LEAGUE_PAGE, _no_redzone)
    rosters = yahoo_web.league_rosters("37808")
    assert list(rosters) == ["Gerçek Ad", "Reis"]
    assert (rosters["Gerçek Ad"]["rank"], rosters["Gerçek Ad"]["record"]) == (1, "5-2-0")


def test_rosters_take_name_from_redzone_when_page_has_none(monkeypatch):
    data = {"service": {"leagues": {"x": {"teams": {"1": {"name": "Redzone Adı"}, "2": {"name": "Reis"}}}}}}
    _league_page(monkeypatch, LEAGUE_PAGE.replace("Gerçek Ad", "My Team"), lambda *a: data)
    assert list(yahoo_web.league_rosters("37808")) == ["Redzone Adı", "Reis"]


def test_rosters_keep_team_when_redzone_fails(monkeypatch):
    _league_page(monkeypatch, LEAGUE_PAGE.replace("Gerçek Ad", "My Team"), _no_redzone)
    assert list(yahoo_web.league_rosters("37808")) == ["My Team", "Reis"]
