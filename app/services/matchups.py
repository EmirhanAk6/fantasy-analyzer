"""Haftalık eşleşmeler ve kategori skorları."""
from app.config import MATCHUP_CACHE_SECONDS
from app.services import public
from app.services.cache import TTLCache
from app.services.rosters import api_league_for
from app.sources import yahoo_web

_cache = TTLCache(MATCHUP_CACHE_SECONDS)  # (league_id, week) -> data


def get_matchups(league_id, week=""):
    """Önce Yahoo API (onaylıysa), olmazsa Yahoo sayfaları giriş çerezleriyle okunur. 2 dk önbellek.
    Hata olursa exception fırlatır."""
    if public.enabled():
        if not public.has_league(league_id):
            raise ValueError("Bu lig yayında değil.")
        return public.matchups(league_id, week)
    key = (league_id, week)
    cached = _cache.get(key)
    if cached is not None:
        return cached

    data = None
    lg = api_league_for(league_id)
    if lg:
        try:
            data = lg.scoreboard(week or None)
            data["source"] = "yahoo_api"
        except Exception:
            data = None
    if data is None:
        data = yahoo_web.scoreboard(league_id, week or None)

    data["league_id"] = league_id
    return _cache.set(data, key)
