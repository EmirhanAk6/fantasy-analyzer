"""Alembic ortamı: modeller app/db/models.py, bağlantı .env'deki DATABASE_URL."""
from alembic import context
from sqlalchemy import create_engine

from app.db.models import Base
from app.db.session import database_url

target_metadata = Base.metadata


def run_migrations_offline():
    context.configure(url=database_url(), target_metadata=target_metadata, literal_binds=True)
    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online():
    url = database_url()
    if not url:
        raise RuntimeError(".env içinde DATABASE_URL tanımlı değil.")
    engine = create_engine(url)
    with engine.connect() as connection:
        context.configure(connection=connection, target_metadata=target_metadata, compare_type=True)
        with context.begin_transaction():
            context.run_migrations()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
