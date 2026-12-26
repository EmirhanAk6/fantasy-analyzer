"""Yahoo pozisyonları: sayfa ayrıştırma, sayfalama, isim eşleştirme, yedek."""
import pytest

from app.services import players, positions
from app.sources import yahoo_web


def row(i, name, text):
    link = f"https://sports.yahoo.com/nba/players/{i}"
    return (f'<tr><td><a href="{link}"><img></a><div><a href="{link}" title="{name}">{name}</a>'
            f'<a href="{link}/news">Player Note</a> <span>{text}</span><br>'
            f'<a href="https://sports.yahoo.com/nba/x-y-1/">8:00 pm vs PHX</a></div></td><td>Pick - C Team</td></tr>')


def page(rows):
    return f"<table>{''.join(rows)}</table>"


def test_parse():
    found, n = yahoo_web.parse_positions(page([
        row(1, "Cooper Flagg", "DAL - SG,SF,PF"), row(2, "Nikola Jokić", "DEN - C"), row(3, "Yeni Biri", "DEN")]))
    assert found == [("Cooper Flagg", "SG,SF,PF"), ("Nikola Jokić", "C")]
    assert n == 3  # pozisyonu olmayan da sayfadaki oyuncu sayısına girer (son sayfa sanılmasın)


def test_paging(monkeypatch):
    urls = []

    def html(s, url):
        urls.append(url)
        start = int(url.split("count=")[1])
        return page([row(i, f"Oyuncu {i}", "LAL - PG,SG") for i in range(start, min(start + 25, 260))])

    monkeypatch.setattr(yahoo_web, "session", lambda: None)
    monkeypatch.setattr(yahoo_web, "get_html", html)
    assert len(yahoo_web.player_positions("123")) == 260
    assert len(urls) == 15 and all("/nba/123/players?status=ALL" in u for u in urls)
    monkeypatch.setattr(yahoo_web, "get_html", lambda s, url: "<p>bakım</p>")
    with pytest.raises(RuntimeError):
        yahoo_web.player_positions("123")


def rows_of(client):
    items = client.get("/api/v1/players", params={"limit": 100}).json()["items"]
    return {p["PLAYER_ID"]: p["POSITION"] for p in items}


def test_applied_with_fallback(client, monkeypatch):
    monkeypatch.setattr(yahoo_web, "player_positions", lambda lid: [
        ("Player0 Name", "PG,SG"), ("Y. Konan Niederhauser", "PF,C"), ("Darius Acuff", "PG"),
        ("Player5 Name", "C"), ("Player5 Name", "SF")])
    pos = rows_of(client)
    assert pos[1000] == "PG,SG"  # Yahoo, NBA'nin G'sinin yerine
    assert pos[1003] == "PF,C" and pos[1007] == "PG"  # kısaltma, Jr.
    assert pos[1001] == "F-C"    # Yahoo'da yok: NBA pozisyonu
    assert pos[1005] == "-"      # aynı ad iki farklı pozisyonla: belirsiz


def test_short_names_do_not_mix(client, monkeypatch):
    import pandas as pd
    monkeypatch.setattr(yahoo_web, "player_positions", lambda lid: [("Jaylin Williams", "PF,C")])
    out = positions.apply(pd.Series(["Jalen Williams", "Jaylin Williams"]), pd.Series(["G-F", "F"]))
    assert list(out) == ["G-F", "PF,C"]


def test_error_keeps_last(client, monkeypatch):
    monkeypatch.setattr(yahoo_web, "player_positions", lambda lid: [("Player0 Name", "PG,SG")])
    assert rows_of(client)[1000] == "PG,SG"

    def broken(lid):
        raise RuntimeError("Yahoo kapalı")

    monkeypatch.setattr(yahoo_web, "player_positions", broken)
    positions._state["time"] = 0.0
    players._cache.clear()
    assert rows_of(client)[1000] == "PG,SG"  # son okunan liste
    positions.clear_cache()
    players._cache.clear()
    assert rows_of(client)[1000] == "G"      # hiç okunamadıysa NBA
