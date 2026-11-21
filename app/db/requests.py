"""Lig istekleri (league_requests tablosu): yayındaki site yazar, bilgisayardaki yayıncı işler."""
from datetime import datetime, timedelta, timezone

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.db.models import LeagueRequest

PENDING, READY, ERROR = "pending", "ready", "error"


def _now():
    return datetime.now(timezone.utc)


def _aware(dt):
    # SQLite saat dilimini saklamaz
    return dt if dt is None or dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def _row(r):
    return {"league_id": r.league_id, "status": r.status, "error": r.error,
            "requested_at": _aware(r.requested_at), "seen_at": _aware(r.seen_at)}


def get(engine, league_id):
    with Session(engine) as s:
        r = s.get(LeagueRequest, league_id)
        return _row(r) if r else None


def request(engine, league_id, retry_after, seen_every):
    """İstek oluşturur ya da yeniler. Hatalı istek retry_after saniye sonra tekrar kuyruğa girer;
    hazır ligin son açılışı en fazla seen_every saniyede bir güncellenir. (kayıt, yeni_mi)"""
    now = _now()
    with Session(engine) as s:
        r = s.get(LeagueRequest, league_id)
        created = r is None
        if created:
            r = LeagueRequest(league_id=league_id, status=PENDING, requested_at=now, seen_at=now)
            s.add(r)
        elif r.status == ERROR and now - _aware(r.requested_at) >= timedelta(seconds=retry_after):
            r.status, r.error, r.requested_at, r.seen_at = PENDING, None, now, now
            created = True
        elif now - _aware(r.seen_at) >= timedelta(seconds=seen_every):
            r.seen_at = now
        s.commit()
        return _row(r), created


def queue_position(engine, league_id):
    """Bekleyen istekler arasında sıra (1 = sıradaki)."""
    with Session(engine) as s:
        r = s.get(LeagueRequest, league_id)
        if not r or r.status != PENDING:
            return None
        return s.scalar(select(func.count()).select_from(LeagueRequest).where(
            LeagueRequest.status == PENDING, LeagueRequest.requested_at <= r.requested_at))


def count(engine, status=None):
    q = select(func.count()).select_from(LeagueRequest)
    if status:
        q = q.where(LeagueRequest.status == status)
    with Session(engine) as s:
        return s.scalar(q)


def pending(engine, limit):
    """Bekleyen istekler, eskiden yeniye."""
    with Session(engine) as s:
        return list(s.scalars(select(LeagueRequest.league_id).where(LeagueRequest.status == PENDING)
                              .order_by(LeagueRequest.requested_at).limit(limit)))


def active(engine, days):
    """Son `days` günde açılmış hazır ligler (yayıncı bunları güncel tutar)."""
    since = _now() - timedelta(days=days)
    with Session(engine) as s:
        return list(s.scalars(select(LeagueRequest.league_id).where(
            LeagueRequest.status == READY, LeagueRequest.seen_at >= since).order_by(LeagueRequest.league_id)))


def set_status(engine, league_id, status, error=None):
    with Session(engine) as s:
        r = s.get(LeagueRequest, league_id)
        if r:
            r.status, r.error = status, (error or None) and error[:300]
            s.commit()


def delete(engine, league_id):
    with Session(engine) as s:
        n = s.query(LeagueRequest).filter(LeagueRequest.league_id == league_id).delete()
        s.commit()
    return n
