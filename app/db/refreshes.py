"""Güncelleme istekleri (league_refreshes) ve yayıncının açık olduğu bilgisi (publisher_status).

Sitedeki "Güncelle" düğmesi isteği yazar, bilgisayardaki yayıncı işler. Zamanlar veritabanının saatiyle
yazılır: bilgisayarın saati kaymışsa "son güncelleme" yanlış görünmesin.
"""
from datetime import timezone

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.db.models import LeagueRefresh, PublisherStatus
from app.db.upsert import upsert

IDLE, PENDING, ERROR = "idle", "pending", "error"
PUBLISHER_ID = 1


def _aware(dt):
    # SQLite saat dilimini saklamaz
    return dt if dt is None or dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def get(engine, league_id):
    with Session(engine) as s:
        r = s.get(LeagueRefresh, league_id)
        return r and {"status": r.status, "error": r.error, "requested_at": _aware(r.requested_at),
                      "finished_at": _aware(r.finished_at), "refreshed_at": _aware(r.refreshed_at)}


def request(engine, league_id):
    """İsteği kuyruğa ekler."""
    with Session(engine) as s:
        upsert(s, LeagueRefresh, [{"league_id": league_id, "status": PENDING, "error": None,
                                   "requested_at": func.now()}], ["league_id"])
        s.commit()


def pending(engine, limit):
    """Bekleyen istekler, eskiden yeniye."""
    with Session(engine) as s:
        return list(s.scalars(select(LeagueRefresh.league_id).where(LeagueRefresh.status == PENDING)
                              .order_by(LeagueRefresh.requested_at).limit(limit)))


def count_pending(engine):
    with Session(engine) as s:
        return s.scalar(select(func.count()).select_from(LeagueRefresh).where(LeagueRefresh.status == PENDING))


def finish(engine, league_id, ok, error=None):
    """İstek işlendi. ok: kadrolar Yahoo'dan yeni okundu. error, ok iken de kısmi hatayı taşıyabilir."""
    values = {"status": IDLE if ok else ERROR, "error": (error or None) and error[:300], "finished_at": func.now()}
    if ok:
        values["refreshed_at"] = func.now()
    with Session(engine) as s:
        s.execute(update(LeagueRefresh).where(LeagueRefresh.league_id == league_id).values(**values))
        s.commit()


def mark_refreshed(engine, league_id):
    """15 dakikalık gönderim ligi Yahoo'dan okudu. Bekleyen istek sırada kalır (hemen ardından işlenir)."""
    with Session(engine) as s:
        upsert(s, LeagueRefresh, [{"league_id": league_id, "refreshed_at": func.now()}], ["league_id"])
        # Önceki denemenin hatası artık geçersiz
        s.execute(update(LeagueRefresh).where(LeagueRefresh.league_id == league_id, LeagueRefresh.status != PENDING)
                  .values(status=IDLE, error=None))
        s.commit()


def delete(engine, league_id):
    with Session(engine) as s:
        s.query(LeagueRefresh).filter(LeagueRefresh.league_id == league_id).delete()
        s.commit()


def beat(engine):
    """Yayıncı açık."""
    with Session(engine) as s:
        upsert(s, PublisherStatus, [{"id": PUBLISHER_ID, "seen_at": func.now()}], ["id"])
        s.commit()


def publisher_seen_at(engine):
    with Session(engine) as s:
        r = s.get(PublisherStatus, PUBLISHER_ID)
        return _aware(r.seen_at) if r else None
