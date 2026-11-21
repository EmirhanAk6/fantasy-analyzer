"""Ligin puanlanan kategorileri (ör. standart 9 kategori, ya da 3PT% ve DD'li ligler).

Ayar gerekmez: kategoriler ligin haftalık eşleşme sayfasındaki sütunlardan okunur
(Yahoo API, Yahoo sayfaları ya da yayın modunda yayındaki eşleşme kaydı). Okunamazsa varsayılan 9 kategori.
"""
from app.config import CATEGORIES_CACHE_SECONDS, CATS, YAHOO_CATS
from app.services import matchups
from app.services.cache import TTLCache

_cache = TTLCache(CATEGORIES_CACHE_SECONDS)  # league_id -> [kategori]
MIN_CATS = 3  # bundan azı tanınırsa sayfa yanlış okunmuştur


def from_yahoo(names):
    """Yahoo kategori adları (FG%, 3PTM, DD ...) -> iç adlar, sıra korunur. Tanınmayan/gösterim sütunları atlanır."""
    out = []
    for name in names:
        cat = YAHOO_CATS.get(str(name).replace("*", "").strip().upper())
        if cat and cat not in out:
            out.append(cat)
    return out


def from_matchups(data):
    """Eşleşme verisinden kategoriler ya da None."""
    names = [c["name"] for m in (data or {}).get("matchups", []) for c in m.get("categories", [])
             if not c.get("display_only")]
    cats = from_yahoo(names)
    return cats if len(cats) >= MIN_CATS else None


def league_categories(league_id):
    """Ligin kategorileri (6 saat önbellek). Bulunamazsa varsayılan 9 kategori (önbelleğe alınmaz, sonra tekrar denenir)."""
    if not league_id:
        return list(CATS)
    cached = _cache.get(league_id)
    if cached is not None:
        return list(cached)
    try:
        cats = from_matchups(matchups.get_matchups(league_id, ""))
    except Exception as e:
        print(f"⚠️  Lig {league_id} kategorileri okunamadı, varsayılan 9 kategori: {e}")
        cats = None
    if not cats:
        return list(CATS)
    return list(_cache.set(cats, league_id))


def clear_cache():
    _cache.clear()
