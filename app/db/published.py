"""Yayın verisi (published_data tablosu): yazma ve okuma.

Yayıncı (bilgisayardaki panel) Supabase'e yazar, buluttaki site aynı tablodan okur.
Her kayıt içeriğin özetini (hash) tutar: değişmeyen veri tekrar gönderilmez, okuyan taraf da
sadece özeti sorgulayıp veri değiştiyse indirir (Supabase aylık trafik sınırı için).
"""
import hashlib
import json

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models import PublishedData
from app.db.upsert import upsert


def content_hash(data):
    raw = json.dumps(data, sort_keys=True, ensure_ascii=False, separators=(",", ":"), default=str)
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def hashes(engine, league_id):
    """{key: content_hash}"""
    with Session(engine) as s:
        return dict(s.execute(
            select(PublishedData.key, PublishedData.content_hash).where(PublishedData.league_id == league_id)
        ).all())


def write(engine, league_id, payloads, known=None):
    """{key: data} yazar; içeriği değişmeyenleri atlar. Yazılan anahtarları döndürür."""
    known = hashes(engine, league_id) if known is None else known
    rows = []
    for key, data in payloads.items():
        h = content_hash(data)
        if known.get(key) != h:
            rows.append({"league_id": league_id, "key": key, "content_hash": h, "data": data})
    if rows:
        with Session(engine) as s:
            upsert(s, PublishedData, rows, ["league_id", "key"])
            s.commit()
    return [r["key"] for r in rows]


def read_hash(engine, league_id, key):
    with Session(engine) as s:
        return s.scalar(select(PublishedData.content_hash).where(
            PublishedData.league_id == league_id, PublishedData.key == key))


def read(engine, league_id, key):
    """(data, content_hash) ya da kayıt yoksa (None, None)."""
    with Session(engine) as s:
        row = s.get(PublishedData, (league_id, key))
        return (row.data, row.content_hash) if row else (None, None)


def _info(data):
    data = data or {}
    # Eski kayıtlarda "featured" yok: onlar yayıncının kendi ligleriydi
    return {"name": data.get("name"), "featured": data.get("featured", True)}


def league_infos(engine):
    """Yayındaki ligler: {league_id: {name, featured}} ("league" kaydı olan her lig).
    featured: yayıncının PUBLISH_LEAGUE_ID'deki ligleri (menüde herkese görünür); ziyaretçinin açtığı ligler değil."""
    with Session(engine) as s:
        rows = s.execute(select(PublishedData.league_id, PublishedData.data).where(PublishedData.key == "league")).all()
    return {lid: _info(data) for lid, data in rows}


def league_info(engine, league_id):
    data, _ = read(engine, league_id, "league")
    return None if data is None else _info(data)


def delete_league(engine, league_id):
    """Ligin tüm yayın kayıtlarını siler. Silinen kayıt sayısını döndürür."""
    with Session(engine) as s:
        n = s.query(PublishedData).filter(PublishedData.league_id == league_id).delete()
        s.commit()
    return n


def keys(engine, league_id, prefix=""):
    with Session(engine) as s:
        return list(s.scalars(select(PublishedData.key).where(
            PublishedData.league_id == league_id, PublishedData.key.startswith(prefix))))
