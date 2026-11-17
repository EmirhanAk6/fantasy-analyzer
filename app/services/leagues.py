"""Hesabın Yahoo NBA ligleri."""
from app.config import LEAGUES_CACHE_SECONDS
from app.services import public
from app.services.cache import TTLCache
from app.sources import yahoo_web

_cache = TTLCache(LEAGUES_CACHE_SECONDS)


def my_leagues():
    """[{id, name, my_team_id, my_team_name}] (10 dk önbellek). Hata olursa exception fırlatır."""
    if public.enabled():
        return public.leagues()
    cached = _cache.get()
    if cached is not None:
        return cached
    return _cache.set(yahoo_web.my_leagues())
