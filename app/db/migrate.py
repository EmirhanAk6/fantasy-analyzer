"""Veritabanı şemasını günceller: python -m app.db.migrate

DATABASE_URL yoksa hiçbir şey yapmaz (panel veritabanısız çalışır).
"""
import sys

from alembic import command
from alembic.config import Config

from app.config import ROOT_DIR
from app.db.session import database_url


def upgrade(url=None):
    """Şemayı günceller. url verilmezse DATABASE_URL (yayıncı, PUBLISH_DATABASE_URL için url verir)."""
    if not (url or database_url()):
        print("DATABASE_URL tanımlı değil, veritabanı adımı atlandı.")
        return 0
    cfg = Config(str(ROOT_DIR / "alembic.ini"))
    cfg.set_main_option("script_location", str(ROOT_DIR / "migrations"))
    if url:
        cfg.attributes["url"] = url
    try:
        command.upgrade(cfg, "head")
    except Exception as e:
        if url:
            print(f"⚠️  Yayın veritabanı güncellenemedi: {e}\n   PUBLISH_DATABASE_URL Supabase'in Session pooler adresi mi, şifre doğru mu?")
            return 1
        print(f"⚠️  Veritabanı güncellenemedi: {e}\n   Docker'da fantazi-db çalışıyor mu (docker compose up -d)?"
              "\n   DATABASE_URL'deki port ve şifre docker-compose / POSTGRES_PASSWORD ile aynı mı?")
        return 1
    print("✅ Veritabanı şeması güncel.")
    return 0


if __name__ == "__main__":
    sys.exit(upgrade())
