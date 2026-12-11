"""Ligin kadro yerleri: Yahoo ayarlar sayfası, servis, oyuncu yanıtı ve yayın."""
from app.services import roster_slots
from app.sources import yahoo_web

SETTINGS_HTML = """
<html><body><table>
<tr><th>Setting</th><th>Value</th></tr>
<tr><td>Max Teams:</td><td>16</td></tr>
<tr><td>Roster Positions:</td><td><b>PG, SG, G, SF, PF, F, C, C, Util, Util, BN, BN, BN, IL, IL, IL</b></td></tr>
<tr><td>IL-eligible statuses:</td><td>Injured (IL-eligible), Out (short-term injury), Out For Season, Questionable, Doubtful</td></tr>
</table></body></html>
"""


def test_parse_settings_page():
    s = yahoo_web.parse_roster_settings(SETTINGS_HTML)
    assert s["positions"][:3] == ["PG", "SG", "G"] and s["positions"].count("IL") == 3
    assert "Questionable" in s["il_statuses"] and len(s["il_statuses"]) == 5


def test_parse_settings_other_layouts():
    # Etiket ve değer tablo dışında (div/span), yerler ayrı etiketlerde
    html = """<div><span>Roster Positions:</span> <span><b>PG</b>, <b>SG</b>, <b>G</b>, <b>SF</b>, <b>PF</b>, <b>F</b>,
    <b>C</b>, <b>C</b>, <b>Util</b>, <b>Util</b>, <b>BN</b>, <b>BN</b>, <b>IL</b>, <b>IL+</b></span></div>
    <p>IL-eligible statuses: Injured (IL-eligible), Out For Season</p><p>Max Teams: 12</p>"""
    s = yahoo_web.parse_roster_settings(html)
    assert s["positions"][-2:] == ["IL", "IL+"] and len(s["positions"]) == 14
    assert s["il_statuses"] == ["Injured (IL-eligible)", "Out For Season"]
    # th/td düzeni
    s = yahoo_web.parse_roster_settings("<table><tr><th>Roster Positions</th><td>PG, C, BN, IL</td></tr></table>")
    assert s == {"positions": ["PG", "C", "BN", "IL"], "il_statuses": []}


def test_parse_settings_missing():
    assert yahoo_web.parse_roster_settings("<html><table><tr><td>Max Teams:</td><td>16</td></tr></table></html>") is None


def test_summarize_counts_active_and_il():
    out = roster_slots.summarize({"positions": ["PG", "C", "Util", "BN", "BN", "IL", "IL+", "NA"], "il_statuses": []})
    assert out["active"] == 5 and out["il"] == 2


def test_players_response_has_roster_slots(client):
    body = client.get("/api/v1/players").json()
    assert body["roster_slots"]["active"] == 13
    assert body["roster_slots"]["il"] == 3


def test_roster_slots_unreadable(client, monkeypatch):
    def boom(lid):
        raise RuntimeError("yok")

    monkeypatch.setattr(yahoo_web, "league_roster_settings", boom)
    roster_slots.clear_cache()
    assert client.get("/api/v1/players").json()["roster_slots"] is None
