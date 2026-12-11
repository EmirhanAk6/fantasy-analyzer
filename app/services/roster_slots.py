"""Ligin kadro yerleri (Yahoo lig ayarları: "Roster Positions").

Her ligde farklıdır (ör. 10 başlangıç + 3 yedek + 3 IL). Takas hesabında kadronun dolu olup olmadığına buna göre bakılır:
aktif yerler (başlangıç + BN) herkese, IL yerleri sadece ligin IL'e izin verdiği durumdaki oyunculara açıktır.
Okunamazsa None: arayüz kullanıcının kadro sınırı sayısına (varsayılan 14) düşer.
"""
from app.config import ROSTER_SLOTS_CACHE_SECONDS
from app.services import public
from app.services.cache import TTLCache
from app.sources import yahoo_web

_cache = TTLCache(ROSTER_SLOTS_CACHE_SECONDS)  # league_id -> slots
IL_SLOTS = {"IL", "IL+", "IR", "IR+"}
INACTIVE_SLOTS = IL_SLOTS | {"NA"}


def summarize(settings):
    """{positions, il_statuses} -> {active, il, positions, il_statuses}. NA (aktif olmayan) yerleri ikisine de sayılmaz."""
    if not settings or not settings.get("positions"):
        return None
    positions = [str(p).strip().upper().replace("UTIL", "Util") for p in settings["positions"]]
    return {
        "active": sum(1 for p in positions if p.upper() not in INACTIVE_SLOTS),
        "il": sum(1 for p in positions if p.upper() in IL_SLOTS),
        "positions": positions,
        "il_statuses": list(settings.get("il_statuses") or []),
    }


def fetch(league_id):
    """Yahoo'dan (ayarlar sayfası) okur; önbellek yok. Hata exception olarak kalır."""
    return summarize(yahoo_web.league_roster_settings(league_id))


def league_slots(league_id):
    """Ligin kadro yerleri ya da None (6 saat önbellek; bulunamazsa önbelleğe alınmaz)."""
    if not league_id:
        return None
    if public.enabled():
        return public.roster_slots(league_id)
    cached = _cache.get(league_id)
    if cached is not None:
        return cached
    try:
        slots = fetch(league_id)
    except Exception as e:
        print(f"⚠️  Lig {league_id} kadro yerleri okunamadı: {e}")
        return None
    return _cache.set(slots, league_id) if slots else None


def clear_cache():
    _cache.clear()


if __name__ == "__main__":
    # Kontrol: python -m app.services.roster_slots 50364 [37808 ...]
    import sys

    for lid in sys.argv[1:] or [""]:
        if not lid:
            print("Kullanım: python -m app.services.roster_slots LIG_ID [LIG_ID ...]")
            break
        try:
            print(lid, fetch(lid))
        except Exception as e:
            print(lid, "HATA:", e)
