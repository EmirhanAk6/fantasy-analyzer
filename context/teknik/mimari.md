# Mimari

Bu dosya kullanılan teknolojileri, katmanlı yapıyı, klasör düzenini ve `/api/v1` uçlarını açıklar. Kod yazarken neyin nereye konacağına buradan bakılır.

## Teknolojiler

- Backend: Python, FastAPI + uvicorn, pandas
- Veri kaynakları:
  - `nba_api` → oyuncu/takım istatistikleri ve pozisyonlar (`PlayerIndex`: G, F, C, G-F ...) (stats.nba.com)
  - ESPN public API → sakatlık raporu
  - Yahoo Fantasy → API (OAuth2) veya giriş çerezleriyle sayfa okuma (requests + BeautifulSoup)
  - Selenium (Chrome) → sadece Yahoo girişi / çerez alma
- Veritabanı: PostgreSQL 17 (Docker), SQLAlchemy 2 + Alembic, sürücü psycopg 3. Opsiyonel: `DATABASE_URL` yoksa panel veritabanısız çalışır.
- Frontend: React 19 + Vite + TypeScript (`frontend/`), TanStack Query, Bootstrap 5.3 CSS (npm), Recharts.
  Derleme çıktısı `frontend/dist` FastAPI tarafından sunulur; CDN kullanılmaz.

## Katmanlar

`api` (HTTP) → `services` (hesaplama, önbellek) → `sources` (dış kaynaklar). Üst katman alttakini çağırır, tersi olmaz.

## Backend (`app/`)

- `main.py` – FastAPI uygulaması: güvenlik middleware'i, API router'ı, `/` + `/assets` (frontend/dist)
- `config.py` – tüm sabitler, kategori listeleri, önbellek süreleri, yerel dosya yolları
- `security.py` – Basic Auth, hatalı deneme kilidi, güvenlik başlıkları (CSP dahil), `.env` yönetimi
- `schemas.py` – `/api/v1` yanıt modelleri (Pydantic)
- `api/v1.py` – JSON GET uçları (arayüzün kullandığı tek API)
- `services/` – `players` (Z-skor, ROS, form tablosu), `injuries`, `rosters` (kaynak sırası + varsayılan lig + DB yedeği),
  `teams` (takım toplamları), `matchups`, `leagues`, `season`, `names` (isim eşleştirme), `cache` (TTLCache),
  `history` (günlük kayıt + arka plan zamanlayıcı)
- `db/` – `session` (bağlantı, `DATABASE_URL`), `models` (tablolar), `queries` (okuma), `upsert`, `migrate` (CLI)
- `sources/` – `nba_stats` (nba_api), `espn` (sakatlık), `yahoo_client` (OAuth2), `yahoo_league` (Yahoo API),
  `yahoo_web` (çerezle sayfa okuma), `yahoo_bot` (Selenium girişi, CLI)
- `snapshot.py` – elle kayıt CLI'ı

Diğer: `migrations/` (Alembic), `docker-compose.yml` (PostgreSQL), `tests/` (pytest; dış kaynaklar `conftest.py`'de sahte verilerle değiştirilir), `baslat.bat` (Windows başlatıcı).

## Frontend (`frontend/src/`)

- `api/` – `client.ts` (fetch + hata), `hooks.ts` (TanStack Query), `types.ts` (= `schemas.py` karşılığı)
- `lib/` – saf hesaplar: `stats.ts` (görünüm/Z/punt/takas), `matchups.ts` (haftalık karşılaştırma), `storage.ts` + vitest testleri
- `components/`, `views/` (Oyuncular, Eşleşmeler, Karşılaştır), `state.tsx` (lig, görünüm, punt, takas)
- Görünümler hash ile: `#oyuncular`, `#eslesmeler`, `#karsilastir`

## API (`/api/v1`)

Kaynak odaklı, yalnızca GET. Hata = HTTP kodu + `{"detail": ...}`: 400/404/422, dış kaynak hatası 502, veritabanı yok 503.

- `GET /api/v1/health`, `GET /api/v1/config`
- `GET /api/v1/players?league_id=&min_minutes=&fantasy_team=&free_agents=&q=&sort=&order=&limit=&offset=` → `{total, count, items}`
- `GET /api/v1/players/{player_id}`
- `GET /api/v1/leagues`
- `GET /api/v1/leagues/{league_id}/rosters | /teams?exclude_injured= | /matchups?week=`
- Geçmiş (veritabanı): `GET /api/v1/players/{id}/history?days=`, `/players/{id}/injuries`,
  `/leagues/{id}/history?days=`, `/leagues/{id}/matchups/history`
