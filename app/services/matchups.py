"""Haftalık eşleşmeler ve kategori skorları."""
from app.config import MATCHUP_CACHE_SECONDS
from app.services import public
from app.services.cache import TTLCache
from app.services.rosters import api_league_for
from app.sources import yahoo_redzone, yahoo_web

_cache = TTLCache(MATCHUP_CACHE_SECONDS)  # (league_id, week) -> data


def forget(league_id):
    """Güncel haftanın önbelleğini siler: sonraki okuma Yahoo'dan yapılır."""
    _cache.discard((league_id, ""))


def _redzone(league_id, week):
    """İçinde bulunulan haftanın skorları (maç sürerken de çalışır). Başka bir hafta istenmişse ya da okunamazsa None."""
    try:
        data = yahoo_redzone.scoreboard(league_id)
    except Exception as e:
        print(f"⚠️  Lig {league_id} canlı eşleşme verisi okunamadı, sayfa okumaya geçiliyor: {e}")
        return None
    if week and str(week) != str(data.get("week")):
        return None
    return data


def get_matchups(league_id, week=""):
    """Önce Yahoo API (onaylıysa), sonra içinde bulunulan hafta için redzone verisi,
    olmazsa Yahoo eşleşme sayfaları giriş çerezleriyle okunur. 2 dk önbellek. Hata olursa exception fırlatır."""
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
        except Exception as e:
            print(f"⚠️  Yahoo API eşleşmeleri okunamadı: {e}")
            data = None
    if data is None:
        current = _cache.get((league_id, ""))
        if not week or (current and str(current.get("week")) == str(week)):
            data = _redzone(league_id, week)
    if data is None:
        data = yahoo_web.scoreboard(league_id, week or None)

    data["league_id"] = league_id
    return _cache.set(data, key)
