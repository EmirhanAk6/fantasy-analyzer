"""Oyuncuların maç maç istatistikleri (kutu skorlar, stats.nba.com).

Bu sezonun maç kayıtları hem oynama oranı (availability) hem de takas oylaması ekranı için kullanılır;
tek çağrı, GAME_LOG_CACHE_SECONDS önbellek. Yayın modunda veri yayından okunur (public.player_games).
"""
import threading

import pandas as pd

from app.config import GAME_LOG_CACHE_SECONDS, GAME_LOG_LIMIT
from app.services.cache import TTLCache
from app.services.names import norm, short_key
from app.services.season import current_season
from app.sources import nba_stats

STAT_COLS = ["PTS", "REB", "AST", "STL", "BLK", "FG3M", "FGM", "FGA", "FTM", "FTA", "TOV"]

_cache = TTLCache(GAME_LOG_CACHE_SECONDS)
_lock = threading.Lock()


def season_box_scores(season=None):
    """Sezonun tüm kutu skorları (DataFrame, önbellekli). Hata olursa exception fırlatır."""
    season = season or current_season()
    cached = _cache.get(season)
    if cached is not None:
        return cached
    with _lock:
        cached = _cache.get(season)
        if cached is not None:
            return cached
        return _cache.set(nba_stats.player_box_scores(season), season)


def _opponent(matchup, team):
    """'ATL @ BOS' → ('BOS', False), 'ATL vs. BOS' → ('BOS', True)."""
    m = str(matchup or "")
    if " @ " in m:
        return m.split(" @ ", 1)[1].strip(), False
    for sep in (" vs. ", " vs "):
        if sep in m:
            return m.split(sep, 1)[1].strip(), True
    return "", True


def _num(v):
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    return None if pd.isna(f) else (int(f) if f.is_integer() else round(f, 1))


def game_rows(logs, limit=GAME_LOG_LIMIT):
    """Bir oyuncunun maçları, yeniden eskiye: [{date, opp, home, wl, MIN, PTS, ... TOV}]."""
    if logs is None or logs.empty:
        return []
    df = logs.assign(_D=pd.to_datetime(logs["GAME_DATE"], errors="coerce")).sort_values("_D", ascending=False).head(limit)
    out = []
    for _, r in df.iterrows():
        opp, home = _opponent(r.get("MATCHUP"), r.get("TEAM_ABBREVIATION"))
        row = {
            "date": r["_D"].strftime("%Y-%m-%d") if pd.notna(r["_D"]) else str(r.get("GAME_DATE"))[:10],
            "opp": opp, "home": home, "wl": (r.get("WL") or None),
            "MIN": _num(r.get("MIN")),
        }
        for c in STAT_COLS:
            row[c] = _num(r.get(c))
        out.append(row)
    return out


def recent_games(box, player_ids, limit=GAME_LOG_LIMIT):
    """{PLAYER_ID (str): maçlar} — sadece istenen oyuncular."""
    if box is None or box.empty:
        return {}
    wanted = {int(p) for p in player_ids}
    sub = box[box["PLAYER_ID"].astype(int).isin(wanted)]
    return {str(int(pid)): game_rows(g, limit) for pid, g in sub.groupby("PLAYER_ID")}


def player_games(player_id, limit=GAME_LOG_LIMIT):
    """Canlı panel: tek oyuncunun son maçları."""
    box = season_box_scores()
    return game_rows(box[box["PLAYER_ID"].astype(int) == int(player_id)], limit)


def roster_player_ids(player_table, rosters):
    """Kadrolardaki oyuncuların NBA ID'leri (isim eşleştirmesiyle, attach_owners ile aynı kural)."""
    names = {norm(p) for info in rosters.values() for p in info.get("players", [])}
    if player_table is None or player_table.empty or not names:
        return []
    n = player_table["PLAYER_NAME"].map(norm)
    s = n.map(short_key)
    hit = player_table[n.isin(names) | s.isin(names)]
    return sorted(int(x) for x in hit["PLAYER_ID"])
