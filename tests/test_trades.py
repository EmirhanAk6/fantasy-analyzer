"""Takas karnesi: Yahoo işlem sayfasından takaslar, takas sonrası toplamlar, yayın."""
import json
from datetime import datetime, timezone

import pandas as pd
import pytest

from tests.conftest import NAMES


def _row(first, players, verb, team, name, stamp):
    links = "".join(
        f'<p> <a href="https://sports.yahoo.com/nba/players/{i}" target="sports">{p}</a> <span class="F-position">MEM - PG</span>'
        f' <a href="https://sports.yahoo.com/nba/players/{i}/news" class="playernote"></a></p>' for i, p in enumerate(players, 6000))
    icon = '<td rowspan="2" class="Ta-c"><span class="F-icon"></span></td>' if first else ""
    return (f'<tr>{icon}<td class="No-pstart">{links}</td><td class="Fz-xxs">{verb}</td><td class="Ta-end"><div><span>'
            f'<a href="https://basketball.fantasysports.yahoo.com/nba/123/{team}">{name}</a> '
            f'<span class="Block F-timestamp">{stamp}</span></span> <a href="/nba/123/{team}"><img alt="logo"></a></div></td></tr>')


def _trade(stamp, gets_a, gets_b, verb="Traded to"):
    return _row(True, gets_a, verb, 1, "Team 0", stamp) + _row(False, gets_b, verb, 2, "Team 1", stamp)


def _page(*trades):
    table = f'<table class="Table Tst-transaction-table"><tbody>{"".join(trades)}</tbody></table>' if trades else ""
    return f'<html><a href="/nba/123/transactions">Transactions</a>{table}<script>x = {{timezone: "Europe\\/Istanbul", a: 1}}</script></html>'


def test_parse_trades_reads_time_sides_and_skips_vetoed():
    from app.sources.yahoo_web import parse_trades

    html = _page(_trade("Jan 2, 1:20 am", ["Naz Reid"], ["Bam Adebayo"]),
                 _trade("Dec 20, 5:24 am", ["Anthony Davis"], ["Cade Cunningham"], "Vetoed Trade to"),
                 _trade("Nov 23, 11:27 pm", ["Ty Jerome", "Tyrese Haliburton"], ["Shai Gilgeous-Alexander"]))
    trades, n = parse_trades(html, "123", 2026)
    assert n == 3
    assert [t["at"].astimezone(timezone.utc).isoformat() for t in trades] == ["2027-01-01T22:20:00+00:00", "2026-11-23T20:27:00+00:00"]
    assert trades[1]["sides"] == [
        {"team_key": "1", "team_name": "Team 0", "gets": ["Ty Jerome", "Tyrese Haliburton"]},
        {"team_key": "2", "team_name": "Team 1", "gets": ["Shai Gilgeous-Alexander"]},
    ]


def test_parse_trades_empty_or_changed_page():
    from app.sources.yahoo_web import parse_trades

    assert parse_trades(_page(), "123", 2026) == ([], 0)
    with pytest.raises(RuntimeError):
        parse_trades("<div>transactions Traded to X</div>", "123", 2026)


def test_league_trades_reads_all_pages(monkeypatch):
    from app.sources import yahoo_web

    pages = {"0": _page(*[_trade("Nov 23, 11:27 pm", ["A"], ["B"])] * 25), "25": _page(_trade("Oct 27, 3:35 pm", ["C"], ["D"]))}
    monkeypatch.setattr(yahoo_web, "session", lambda: None)
    monkeypatch.setattr(yahoo_web, "get_html", lambda s, url: pages[url.split("count=")[1]])
    assert len(yahoo_web.league_trades("123", 2026)) == 26


def test_totals_count_only_games_after_trade():
    from app.services.trades import totals_since

    games = [{"date": "2026-12-05", "dnp": True, "PTS": 0}, {"date": "2026-12-03", "PTS": 20, "TOV": None}, {"date": "2026-12-01", "PTS": 30}]
    r = totals_since(games, "2026-12-02")
    assert (r["gp"], r["team_games"], r["totals"]["PTS"], r["totals"]["TOV"]) == (1, 2, 20, 0)


def _setup(monkeypatch):
    """Team 0, Player0'ı verip Player6'yı aldı: 24 Kasım 00:21 (İstanbul) = 23 Kasım (ABD Doğu)."""
    from app.sources import nba_stats, yahoo_web

    monkeypatch.setattr(yahoo_web, "league_trades", lambda lid, year: [{
        "at": datetime(2026, 11, 23, 21, 21, tzinfo=timezone.utc),
        "sides": [{"team_key": "1", "team_name": "Team 0", "gets": [NAMES[6]]}, {"team_key": "2", "team_name": "Team 1", "gets": [NAMES[0]]}],
    }])
    row = dict.fromkeys(nba_stats.BOX_COLS, 1) | {"PLAYER_ID": 1000, "TEAM_ABBREVIATION": "T0", "MATCHUP": "T0 vs. T1", "WL": "W", "PTS": 25}
    box = pd.DataFrame([row | {"GAME_ID": "1", "GAME_DATE": "2026-11-23"}, row | {"GAME_ID": "2", "GAME_DATE": "2026-11-22"}])
    monkeypatch.setattr(nba_stats, "player_box_scores", lambda season: box.copy())


def _check(data):
    [t] = data["items"]
    assert (t["date"], t["at"]) == ("2026-11-23", "2026-11-23T21:21:00+00:00")
    assert (t["a"]["team_name"], t["b"]["team_name"]) == ("Team 0", "Team 1")
    [p] = t["a"]["gives"]
    assert (p["id"], p["gp"], p["totals"]["PTS"]) == (1000, 1, 25)  # takastan önceki maç sayılmaz
    assert t["b"]["gives"][0]["id"] == 1006


def test_trade_report_local_and_published(client, go_public, monkeypatch):
    _setup(monkeypatch)
    _check(client.get("/api/v1/leagues/123/trades").json())
    from app.services.publish import publish
    assert publish()["errors"] == {}
    _check(go_public().get("/api/v1/leagues/123/trades").json())


def test_unreadable_page_keeps_published_trades(client, go_public, monkeypatch):
    from app.services import trades
    from app.services.publish import publish
    from app.sources import yahoo_web

    _setup(monkeypatch)
    publish()

    def broken(lid, year):
        raise RuntimeError("sayfa okunamadı")

    monkeypatch.setattr(yahoo_web, "league_trades", broken)
    trades._cache.clear()
    assert publish()["errors"] == {}
    _check(go_public().get("/api/v1/leagues/123/trades").json())


def test_backup_rosters_are_not_recorded_as_today(db_client, monkeypatch):
    """Yahoo okunamayınca eski league_rosters.json bugünün kadrosu diye kaydedilmez."""
    from app.services import history, rosters
    from app.sources import yahoo_web

    def down(lid):
        raise RuntimeError("Yahoo kapalı")

    monkeypatch.setattr(yahoo_web, "league_rosters", down)
    monkeypatch.setattr(rosters, "default_league_id", lambda: "123")
    rosters.LEAGUE_ROSTERS_FILE.write_text(json.dumps({"Eski Takım": [NAMES[0]]}), encoding="utf-8")
    rosters._cache.clear()
    out = history.record_snapshot(["123"])["leagues"]["123"]
    assert out["teams"] == 0 and "league_rosters.json" in out["skipped"]
