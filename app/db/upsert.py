"""INSERT ... ON CONFLICT DO UPDATE (PostgreSQL ve testlerdeki SQLite için)."""
from sqlalchemy import func


def upsert(session, model, rows, conflict_cols):
    """rows: dict listesi. Çakışmada conflict_cols dışındaki verilen sütunlar güncellenir."""
    if not rows:
        return
    dialect = session.get_bind().dialect.name
    if dialect == "postgresql":
        from sqlalchemy.dialects.postgresql import insert
    elif dialect == "sqlite":
        from sqlalchemy.dialects.sqlite import insert
    else:
        raise RuntimeError(f"Desteklenmeyen veritabanı: {dialect}")

    stmt = insert(model)
    update = {c: stmt.excluded[c] for c in rows[0] if c not in conflict_cols}
    if "updated_at" in model.__table__.columns:
        update["updated_at"] = func.now()
    if update:
        stmt = stmt.on_conflict_do_update(index_elements=conflict_cols, set_=update)
    else:
        stmt = stmt.on_conflict_do_nothing(index_elements=conflict_cols)
    # PostgreSQL parametre sınırı için parçalara böl
    chunk = max(1, 30000 // max(len(rows[0]), 1))
    for i in range(0, len(rows), chunk):
        session.execute(stmt.values(rows[i:i + chunk]))
