# Komutlar

Bu dosya projede doğrulanmış kurulum, çalıştırma, test ve bakım komutlarını içerir. Burada olmayan bir komut uydurulmaz; yeni komut eklenirse bu dosya güncellenir.

## Kurulum

- Python bağımlılıkları: `pip install -r requirements.txt` (test için ayrıca `requirements-dev.txt`)
- Veritabanı: `.env.example` → `.env` (POSTGRES_PASSWORD, DATABASE_URL), `docker compose up -d`, `python -m app.db.migrate`
  (`baslat.bat` bunları otomatik yapar)
- Arayüz: `cd frontend && npm install && npm run build` (`baslat.bat` Node.js varsa otomatik derler)

## Yahoo bağlantısı

- Çerezle giriş: `python -m app.sources.yahoo_bot --login`
- Yahoo API (opsiyonel): `yahoo_config.example.json` → `yahoo_config.json`, sonra `python -m app.sources.yahoo_client`

## Çalıştırma

- `baslat.bat` veya `python -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --proxy-headers`
- Geliştirirken aynı komuta `--reload` eklenir. `baslat.bat` reload kullanmaz; backend kodu değişince sunucu yeniden başlatılmalı.
- Arayüz geliştirme: sunucu açıkken `cd frontend && npm run dev` → http://localhost:5173 (`/api` 8000'e yönlenir)
- Panel: http://localhost:8000 (ilk açılışta şifre konsola yazılır), API dokümanı: http://localhost:8000/api/docs

## Kayıt (snapshot)

- Elle kayıt: `python -m app.snapshot [lig_id ...]` (sunucu açıkken 6 saatte bir otomatik)

## Test ve denetim

- Backend: `python -m pytest`
  (gerçek PostgreSQL ile: `TEST_DATABASE_URL=... python -m pytest`; yoksa SQLite)
- Arayüz: `cd frontend && npm test`, tip kontrolü: `npm run typecheck`

## Şema değişikliği

`app/db/models.py`'yi düzenle → `python -m alembic revision --autogenerate -m "..."` → `python -m app.db.migrate`
