"""Veritabanı bağlantısı. DATABASE_URL yoksa get_engine() None döner ve geçmiş özellikleri kapalı olur."""
from contextlib import contextmanager

from sqlalchemy import create_engine, text
from sqlalchemy.orm import Session

from app.config import get_env

_state = {"engine": None, "url": None}


def normalize_url(url):
    """Supabase/Render 'postgresql://' verir; SQLAlchemy'nin psycopg 3 sürücüsünü kullanmasını sağla."""
    if not url:
        return url
    for prefix in ("postgresql://", "postgres://"):
        if url.startswith(prefix):
            return "postgresql+psycopg://" + url[len(prefix):]
    return url


def database_url():
    return normalize_url(get_env("DATABASE_URL"))


def get_engine():
    url = database_url()
    if not url:
        return _state["engine"]  # testlerde set_engine ile verilmiş olabilir
    if _state["engine"] is None or _state["url"] != url:
        _state["engine"] = create_engine(url, pool_pre_ping=True)
        _state["url"] = url
    return _state["engine"]


def set_engine(engine):
    """Testler için: hazır bir engine kullan."""
    _state.update(engine=engine, url=None)


def enabled():
    return get_engine() is not None


@contextmanager
def session_scope():
    """İşlem bloğu: hata olursa geri alınır, olmazsa commit edilir."""
    engine = get_engine()
    if engine is None:
        raise RuntimeError("Veritabanı ayarlı değil (.env içinde DATABASE_URL yok).")
    session = Session(engine)
    try:
        yield session
        session.commit()
    except Exception:
        session.rollback()
        raise
    finally:
        session.close()


def status():
    """{configured, available, error}"""
    engine = get_engine()
    if engine is None:
        return {"configured": False, "available": False, "error": None}
    try:
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
        return {"configured": True, "available": True, "error": None}
    except Exception as e:
        return {"configured": True, "available": False, "error": str(e).splitlines()[0]}
