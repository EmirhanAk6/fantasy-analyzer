"""Yayın modu (buluttaki site): veri sadece veritabanındaki yayın kayıtlarından okunur.

PUBLIC_LEAGUE_ID ayarlıysa açıktır. Yahoo, NBA ve ESPN'e hiç bağlanılmaz; veriyi bilgisayardaki
panel (app/services/publish.py) gönderir. Sadece bu lig gösterilir.
"""
import threading
import time
from datetime import date, timedelta

import pandas as pd

from app.config import PUBLIC_CHECK_SECONDS, public_league_id
from app.db import published
from app.db import session as db
from app.services.names import norm, short_key

_cache = {}  # key -> {"hash", "data", "checked"}
_lock = threading.Lock()


class NotPublished(RuntimeError):
    """İstenen veri henüz yayına gönderilmemiş."""


def enabled():
    return bool(public_league_id())


def league_id():
    return public_league_id()


def get(key, required=True):
    """Yayın kaydını döndürür. PUBLIC_CHECK_SECONDS'ta bir sadece özet sorgulanır, değiştiyse veri indirilir."""
    data = _fetch(key)
    if data is None and required:
        raise NotPublished("Veri henüz yayınlanmadı. Bilgisayardaki panelin açık olduğundan emin ol.")
    return data


def _fetch(key):
    now = time.time()
    entry = _cache.get(key)
    if entry and now - entry["checked"] < PUBLIC_CHECK_SECONDS:
        return entry["data"]
    engine = db.get_engine()
    if engine is None:
        raise RuntimeError("Yayın modu için DATABASE_URL gerekli.")
    with _lock:
        entry = _cache.get(key)
        if entry and now - entry["checked"] < PUBLIC_CHECK_SECONDS:
            return entry["data"]
        lid = league_id()
        h = published.read_hash(engine, lid, key)
        if entry and h == entry["hash"]:
            entry["checked"] = now
            return entry["data"]
        data, h = published.read(engine, lid, key) if h else (None, None)
        _cache[key] = {"hash": h, "data": data, "checked": now}
        return data


def clear_cache():
    _cache.clear()


# ---------- Canlı uçların karşılıkları ----------
def player_table():
    """build_player_table() ile aynı biçimde DataFrame (NORM/SHORT dahil)."""
    df = pd.DataFrame(get("players"))
    df["NORM"] = df["PLAYER_NAME"].map(norm)
    df["SHORT"] = df["NORM"].map(short_key)
    return df


def rosters():
    data = get("rosters")
    return data["rosters"], data.get("source")


def leagues():
    # Ziyaretçiler başka kişiler: "Benim takımım" bilgisi yayında gösterilmez
    info = get("league")
    return [{"id": league_id(), "name": info.get("name") or "Lig", "my_team_id": None, "my_team_name": None}]


def matchups(week=""):
    key = f"matchups:week:{week}" if week else "matchups:current"
    data = get(key, required=False)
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
    data = get("history:players", required=False)
    if data is None:
        raise NotPublished("Oyuncu geçmişi henüz yayınlanmadı.")
    entry = data.get(str(player_id))
    if not entry:
        return None, []
    since = _since(days)
    return entry["name"], [r for r in entry["items"] if r["date"] >= since]


def player_injuries(player_id, days):
    data = get("history:injuries", required=False) or {}
    since = _since(days)
    return [r for r in data.get(str(player_id), []) if r["date"] >= since]


def last_published():
    meta = get("meta", required=False) or {}
    return meta.get("published_at")
