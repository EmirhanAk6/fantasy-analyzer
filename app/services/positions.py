"""Oyuncuların Yahoo'da oynayabildiği pozisyonlar ("PG,SG,SF").

Yahoo oyuncu listesinden okunur, 24 saat önbellek. Okunamazsa son okunan liste, o da yoksa NBA pozisyonu (G, F, C) kalır.
Sonuç oyuncu tablosunun POSITION sütununa yazılır; yayına da tabloyla birlikte gider.
"""
import time

import pandas as pd

from app.config import POSITIONS_CACHE_SECONDS, get_env
from app.services.names import norm, short_key
from app.sources import yahoo_web

_state = {"data": {}, "time": 0.0}


def clear_cache():
    _state.update(data={}, time=0.0)


def _league_id():
    """Sayfası okunacak lig: varsayılan lig, yoksa yayınlanan ilk lig."""
    from app.services.rosters import default_league_id

    published = [x.strip() for x in (get_env("PUBLISH_LEAGUE_ID") or "").split(",") if x.strip().isdigit()]
    return default_league_id() or next(iter(published), "")


def eligible():
    """{norm(ad): "PG,SG"}. Aynı ada farklı pozisyonlar düşerse (isim çakışması) o ad alınmaz."""
    if _state["data"] and time.time() - _state["time"] < POSITIONS_CACHE_SECONDS:
        return _state["data"]
    league_id = _league_id()
    if not league_id:
        return _state["data"]
    try:
        found = yahoo_web.player_positions(league_id)
    except Exception as e:
        print(f"⚠️  Yahoo pozisyonları okunamadı (önceki liste ya da NBA pozisyonları kullanılıyor): {e}")
        return _state["data"]
    out, clash = {}, set()
    for name, pos in found:
        k = norm(name)
        if out.setdefault(k, pos) != pos:
            clash.add(k)
    for k in clash:
        del out[k]
    if out:
        _state.update(data=out, time=time.time())
    return out


def apply(names, current):
    """Yahoo pozisyonu bilinenlerde onu, diğerlerinde `current` değerini (NBA) içeren sütun.
    Kısaltılmış adla ("y niederhauser") eşleşme sadece Yahoo'nun kendisi kısaltmışsa olur: J. Williams'lar karışmasın."""
    data = eligible()
    keys = names.map(norm)
    found = keys.map(data)
    return found.fillna(keys.map(short_key).map(data)).fillna(current) if data else pd.Series(current, index=names.index)
