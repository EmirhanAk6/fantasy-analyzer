"""Yayın modu (buluttaki site): veri sadece veritabanındaki yayın kayıtlarından okunur.

PUBLIC_LEAGUE_ID ayarlıysa açıktır. Yahoo, NBA ve ESPN'e hiç bağlanılmaz; veriyi bilgisayardaki
panel (app/services/publish.py) gönderir. Yayına gönderilmiş tüm ligler gösterilir; PUBLIC_LEAGUE_ID
varsayılan (ilk açılışta seçili) ligdir. Oyuncu tablosu ve geçmiş liglerden bağımsızdır (PUBLISH_SHARED_ID).
"""
import threading
import time
from datetime import date, timedelta

import pandas as pd

from app.config import PUBLIC_CHECK_SECONDS, PUBLISH_SHARED_ID, public_league_id
from app.db import published
from app.db import session as db
from app.services.names import norm, short_key

_cache = {}  # (league_id, key) -> {"hash", "data", "checked"}
_leagues = {"data": None, "checked": 0.0}
_lock = threading.Lock()


class NotPublished(RuntimeError):
    """İstenen veri henüz yayına gönderilmemiş."""


def enabled():
    return bool(public_league_id())


def default_league():
    return public_league_id()


def _engine():
    engine = db.get_engine()
    if engine is None:
        raise RuntimeError("Yayın modu için DATABASE_URL gerekli.")
    return engine


def get(key, league_id=None, required=True):
    """Yayın kaydını döndürür. PUBLIC_CHECK_SECONDS'ta bir sadece özet sorgulanır, değiştiyse veri indirilir."""
    data = _fetch(league_id or default_league(), key)
    if data is None and required:
        raise NotPublished("Veri henüz yayınlanmadı. Bilgisayardaki panelin açık olduğundan emin ol.")
    return data


def _shared(key, required=True):
    """Liglerden bağımsız kayıt. Eski yayıncı bunu varsayılan ligin altına yazıyordu; o da denenir."""
    data = get(key, PUBLISH_SHARED_ID, required=False)
    if data is None:
        data = get(key, default_league(), required=required)
    return data


def _fetch(league_id, key):
    now = time.time()
    ck = (league_id, key)
    entry = _cache.get(ck)
    if entry and now - entry["checked"] < PUBLIC_CHECK_SECONDS:
        return entry["data"]
    engine = _engine()
    with _lock:
        entry = _cache.get(ck)
        if entry and now - entry["checked"] < PUBLIC_CHECK_SECONDS:
            return entry["data"]
        h = published.read_hash(engine, league_id, key)
        if entry and h == entry["hash"]:
            entry["checked"] = now
            return entry["data"]
        data, h = published.read(engine, league_id, key) if h else (None, None)
        _cache[ck] = {"hash": h, "data": data, "checked": now}
        return data


def clear_cache():
    _cache.clear()
    _leagues.update(data=None, checked=0.0)


# ---------- Ligler ----------
def _published_leagues():
    """{league_id: ad} (PUBLIC_CHECK_SECONDS önbellek)."""
    now = time.time()
    if _leagues["data"] is None or now - _leagues["checked"] >= PUBLIC_CHECK_SECONDS:
        names = published.league_names(_engine())
        names.pop(PUBLISH_SHARED_ID, None)
        _leagues.update(data=names, checked=now)
    return _leagues["data"]


def has_league(league_id):
    """Varsayılan lig (henüz gönderilmemiş olsa da) ve yayına gönderilmiş ligler vardır."""
    return league_id == default_league() or league_id in _published_leagues()


def leagues():
    """Yayındaki ligler; varsayılan lig başta, diğerleri ada göre.
    Ziyaretçiler başka kişiler: "Benim takımım" bilgisi yayında gösterilmez."""
    names = dict(_published_leagues())
    default = default_league()
    names.setdefault(default, None)
    order = [default] + sorted((lid for lid in names if lid != default), key=lambda lid: (names[lid] or "").lower())
    return [{"id": lid, "name": names[lid] or f"Lig {lid}", "my_team_id": None, "my_team_name": None} for lid in order]


# ---------- Canlı uçların karşılıkları ----------
def player_table():
    """build_player_table() ile aynı biçimde DataFrame (NORM/SHORT dahil)."""
    df = pd.DataFrame(_shared("players"))
    df["NORM"] = df["PLAYER_NAME"].map(norm)
    df["SHORT"] = df["NORM"].map(short_key)
    return df


def rosters(league_id):
    data = get("rosters", league_id)
    return data["rosters"], data.get("source")


def matchups(league_id, week=""):
    key = f"matchups:week:{week}" if week else "matchups:current"
    data = get(key, league_id, required=False)
    if data is None:
        if week:
            raise ValueError(f"{week}. hafta yayında yok.")
        raise NotPublished("Eşleşmeler henüz yayınlanmadı.")
    return data


# ---------- Geçmiş ----------
def _since(days):
    return (date.today() - timedelta(days=days)).isoformat()


def player_history(player_id, days):
    """(oyuncu adı, kayıtlar) ya da (None, [])."""
    data = _shared("history:players", required=False)
    if data is None:
        raise NotPublished("Oyuncu geçmişi henüz yayınlanmadı.")
    entry = data.get(str(player_id))
    if not entry:
        return None, []
    since = _since(days)
    return entry["name"], [r for r in entry["items"] if r["date"] >= since]


def player_injuries(player_id, days):
    data = _shared("history:injuries", required=False) or {}
    since = _since(days)
    return [r for r in data.get(str(player_id), []) if r["date"] >= since]


def last_published():
    meta = _shared("meta", required=False) or {}
    return meta.get("published_at")
