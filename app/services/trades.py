"""Takas karnesi: gerçekleşen takaslar ve oyuncuların takastan sonraki toplam istatistikleri.

Takaslar ve zamanları Yahoo'nun işlem sayfasından okunur (`yahoo_web.league_trades`); veto edilenler sayılmaz.
Yayıncı takasları lig başına `trades` kaydı olarak gönderir; istatistikler sitede `season_games` kaydından hesaplanır.
"""
from datetime import timezone
from zoneinfo import ZoneInfo

from app.config import PUBLISH_SHARED_ID, ROSTERS_CACHE_SECONDS
from app.services import game_logs, public
from app.services.cache import TTLCache
from app.services.names import norm, short_key
from app.services.players import build_player_table
from app.services.season import current_season
from app.sources import yahoo_web

SUM_COLS = ["PTS", "REB", "AST", "STL", "BLK", "FG3M", "FGM", "FGA", "FTM", "FTA", "TOV"]
NBA_TZ = ZoneInfo("America/New_York")  # maç günleri ABD Doğu saatiyle
_cache = TTLCache(ROSTERS_CACHE_SECONDS)


def find_trades(league_id):
    """Bu sezonun takasları, yeniden eskiye (Yahoo'dan). Yahoo hatası exception olarak kalır.
    `at`: takas anı (UTC, arayüz ziyaretçinin saatiyle gösterir); `date`: ABD Doğu günü (maç günleriyle karşılaştırılır)."""
    cached = _cache.get(league_id)
    if cached is not None:
        return cached
    found = yahoo_web.league_trades(league_id, int(current_season()[:4]))
    if not found:
        return _cache.set([], league_id)
    table = build_player_table()
    ids = dict(zip(table["SHORT"], table["PLAYER_ID"])) | dict(zip(table["NORM"], table["PLAYER_ID"]))

    def side(team, players):
        out = []
        for p in players:
            n = norm(p)
            pid = ids.get(n, ids.get(short_key(n)))
            out.append({"id": None if pid is None else int(pid), "name": p})
        return {"team_key": team["team_key"], "team_name": team["team_name"], "gives": out}

    trades = []
    for t in sorted(found, key=lambda t: t["at"], reverse=True):
        a, b = t["sides"]  # bir tarafın verdikleri = diğerinin aldıkları
        trades.append({"date": t["at"].astimezone(NBA_TZ).date().isoformat(),
                       "at": t["at"].astimezone(timezone.utc).isoformat(),
                       "a": side(a, b["gets"]), "b": side(b, a["gets"])})
    return _cache.set(trades, league_id)


def totals_since(games, since):
    """Oyuncunun `since` gününden itibaren oynadığı maç sayısı, takımının maç sayısı ve toplamları."""
    rows = [g for g in games if g["date"] >= since]
    played = [g for g in rows if not g.get("dnp")]
    return {"gp": len(played), "team_games": len(rows),
            "totals": {c: sum(g.get(c) or 0 for g in played) for c in SUM_COLS}}


def report(league_id):
    """Takaslar + her oyuncunun takastan sonraki toplamları."""
    if public.enabled():
        trades = public.get("trades", league_id, required=False) or []
        season = public.get("season_games", PUBLISH_SHARED_ID, required=False) if trades else None
        games_of = (lambda pid: game_logs.expand_season(season, pid)) if season else (lambda pid: [])
    else:
        trades = find_trades(league_id)
        box = game_logs.season_box_scores() if trades else None
        wanted = {p["id"] for t in trades for k in ("a", "b") for p in t[k]["gives"] if p["id"] is not None}
        logs = game_logs.season_games(box, wanted) if trades else None
        games_of = lambda pid: game_logs.expand_season(logs, pid)

    def with_stats(side, since):
        return {**side, "gives": [{**p, **totals_since(games_of(p["id"]) if p["id"] is not None else [], since)} for p in side["gives"]]}

    return [{"date": t["date"], "at": t.get("at"), "a": with_stats(t["a"], t["date"]), "b": with_stats(t["b"], t["date"])} for t in trades]
