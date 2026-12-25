"""Lig kadroları ve puan durumu.

Kaynak sırası: Yahoo API (onaylıysa) -> Yahoo sayfaları (giriş çerezleriyle)
-> league_rosters.json (bot çıktısı, sadece varsayılan lig için)
-> veritabanındaki son kayıt (DATABASE_URL ayarlıysa).
"""
import json
import threading
import time

from app.config import (
    LEAGUE_ID_FILE,
    LEAGUE_ROSTERS_FILE,
    ROSTERS_CACHE_SECONDS,
    YAHOO_API_RETRY_SECONDS,
    YAHOO_CONFIG_FILE,
)
from app.db import queries
from app.db import session as db
from app.services import public
from app.services.cache import TTLCache
from app.sources import yahoo_web
from app.sources.yahoo_league import YahooLeague

LIVE_SOURCES = ("yahoo_api", "yahoo_web")  # diğer kaynaklar (dosya, veritabanı) eski veridir
_league = {"obj": None}
_league_lock = threading.Lock()
_api_state = {"disabled_until": 0, "error": None}
_cache = TTLCache(ROSTERS_CACHE_SECONDS)  # league_id -> (rosters, source)
last_source = {"value": None}  # son kullanılan kaynak (eski /api/teams yanıtı için)


def default_league_id():
    """league_id.txt (bot) veya yahoo_config.json'dan varsayılan lig ID. Yayın modunda PUBLIC_LEAGUE_ID."""
    if public.enabled():
        return public.default_league()
    try:
        v = LEAGUE_ID_FILE.read_text(encoding="utf-8").strip()
        if v:
            return v
    except FileNotFoundError:
        pass
    try:
        return str(json.loads(YAHOO_CONFIG_FILE.read_text(encoding="utf-8")).get("league_id") or "")
    except Exception:
        return ""


def yahoo_api_status():
    return {
        "available": time.time() >= _api_state["disabled_until"],
        "error": _api_state["error"],
    }


def _get_league():
    with _league_lock:
        if _league["obj"] is None:
            _league["obj"] = YahooLeague()
        return _league["obj"]


def _disable_api(error):
    _api_state.update(disabled_until=time.time() + YAHOO_API_RETRY_SECONDS, error=str(error))


def api_league_for(league_id):
    """Yahoo API bu lig için kullanılabiliyorsa YahooLeague, yoksa None.
    API onaysız/ayarsızsa 10 dk boyunca tekrar denenmez (sayfa hızlı kalsın)."""
    if time.time() < _api_state["disabled_until"]:
        return None
    try:
        lg = _get_league()
    except Exception as e:
        _disable_api(e)
        return None
    return lg if lg.league_key.endswith(f".l.{league_id}") else None


def forget(league_id):
    """Ligin önbelleğini siler: sonraki okuma Yahoo'dan yapılır."""
    _cache.discard(league_id)


def _from_json_file():
    """yahoo_bot (Selenium) çıktısını okur."""
    data = json.loads(LEAGUE_ROSTERS_FILE.read_text(encoding="utf-8"))
    return {
        team: info if isinstance(info, dict) else {"players": info, "rank": None, "record": None}
        for team, info in data.items()
    }


def _from_api(lg):
    standings = lg.standings()
    rosters = lg.rosters()
    for info in rosters.values():
        s = standings.get(info["team_key"], {})
        info.update(rank=s.get("rank"), record=s.get("record"), manager=s.get("manager"))
    return rosters


def load_rosters(league_id=""):
    """Seçili ligin kadroları: ({takım adı: {players, rank, record, ...}}, kaynak). 5 dk önbellek."""
    league_id = str(league_id or default_league_id()).strip()
    if not league_id:
        raise RuntimeError("Lig seçilmedi. Menüden bir lig seçin veya lig ID girin.")
    if public.enabled():
        if not public.has_league(league_id):
            raise ValueError("Bu lig yayında değil.")
        return public.rosters(league_id)

    cached = _cache.get(league_id)
    if cached:
        last_source["value"] = cached[1]
        return cached

    errors = []
    login_error = None  # Yahoo oturumu kapalıysa çağıran ayırt edebilsin (yayıncı isteği sırada tutar)
    rosters = source = None
    lg = api_league_for(league_id)
    if lg:
        try:
            rosters, source = _from_api(lg), "yahoo_api"
        except Exception as e:
            _disable_api(e)
    if rosters is None:
        try:
            rosters, source = yahoo_web.league_rosters(league_id), "yahoo_web"
        except yahoo_web.LoginRequired as e:
            login_error = e
            errors.append(str(e))
        except Exception as e:
            errors.append(str(e))
    if rosters is None and league_id == default_league_id():
        try:
            rosters, source = _from_json_file(), "league_rosters.json"
        except FileNotFoundError:
            pass
    if rosters is None and db.enabled():
        try:
            rosters = queries.latest_rosters(league_id)
            source = "database" if rosters else None
        except Exception as e:
            errors.append(f"Veritabanı: {e}")
    if rosters is None:
        if login_error:
            raise login_error
        raise RuntimeError(errors[0] if errors else "Lig verisi alınamadı.")

    last_source["value"] = source
    return _cache.set((rosters, source), league_id)
