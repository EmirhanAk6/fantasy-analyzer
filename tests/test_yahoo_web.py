"""Yahoo sayfa ayrıştırması."""
from app.sources import yahoo_web

PAGE = """
<nav><a href="/nba/37808/1">My Team</a><a href="/nba/37808/1?tab=roster">Roster</a></nav>
<table>
  <tr><td>1</td><td><a href="/nba/37808/1">Alex'in Takımı</a></td><td>5-2-0</td></tr>
  <tr><td>2</td><td><a href="/nba/37808/2">Reis</a></td><td>4-3-0</td></tr>
</table>
"""


def test_parse_teams_skips_my_team_nav_link():
    teams = yahoo_web.parse_teams(PAGE, "37808")
    assert teams["1"] == {"name": "Alex'in Takımı", "rank": 1, "record": "5-2-0"}
    assert teams["2"]["name"] == "Reis"


def test_my_team_only_in_nav_uses_redzone_name(monkeypatch):
    """Kendi takımın sayfada sadece "My Team" diye geçiyorsa gerçek adı redzone'dan alınır."""
    from app.sources import yahoo_redzone

    page = PAGE.replace("Alex'in Takımı", "My Team")
    assert yahoo_web.parse_teams(page, "37808")["1"]["name"] == "My Team"  # yedek olarak kalır
    monkeypatch.setattr(yahoo_web, "session", lambda: None)
    monkeypatch.setattr(yahoo_web, "get_html", lambda s, url: page if url.endswith("/37808") else "")
    monkeypatch.setattr(yahoo_redzone, "fetch", lambda lid, s=None: {"service": {"leagues": {"x": {"teams": {
        "1": {"name": "ACLSİZ SİGORTASIZ GS STORE"}, "2": {"name": "Reis"}}}}}})
    assert list(yahoo_web.league_rosters("37808")) == ["ACLSİZ SİGORTASIZ GS STORE", "Reis"]
