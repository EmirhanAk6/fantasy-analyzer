"""NBA maç takvimi (haftalık maç sayısı, eşleşme tahmini ve serbest oyuncu önerisi için).

Biçim: {"season": "2026-27", "games": [[tarih, ev, deplasman, başlangıç UTC], ...]} tarihe göre sıralı, maç başına bir satır.
Tarih ABD Doğu saatine göre (Yahoo'nun günü). Hesaplar arayüzde (`frontend/src/lib/schedule.ts`).
"""
from app.config import AVAIL_HISTORY_CACHE_SECONDS
from app.services import public
from app.services.cache import TTLCache
from app.services.season import current_season
from app.sources import nba_stats

_cache = TTLCache(AVAIL_HISTORY_CACHE_SECONDS)


def season_schedule():
    """Sezon takvimi. Yayın modunda yayından; değilse stats.nba.com (24 saat önbellek). Hata exception olarak kalır."""
    if public.enabled():
        return public.schedule()
    season = current_season()
    cached = _cache.get(season)
    if cached is not None:
        return cached
    df = nba_stats.season_games(season).sort_values(["DATE", "START", "HOME"])
    if df.empty:
        raise RuntimeError(f"{season} takvimi boş geldi.")
    return _cache.set({"season": season, "games": df[["DATE", "HOME", "AWAY", "START"]].values.tolist()}, season)
