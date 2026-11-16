# Proje Kararları

Bu dosya kesinleşmiş ve gelecekteki çalışmaları etkileyecek kararları kaydeder. Geçici fikirler veya henüz onaylanmamış seçenekler buraya yazılmaz.

| Tarih | Karar | Gerekçe | Durum | Etkilediği alanlar |
|---|---|---|---|---|
| 2026-11-15 | Sunucu yerelde (Windows) çalışır, sadece `127.0.0.1`'e bağlanır; dışarıdan erişim Tailscale üzerinden | Paneli internete açmadan güvenli uzaktan erişim | aktif (çok kullanıcılı yapıya geçişte yeniden değerlendirilecek) | `baslat.bat`, `app/security.py` |
| 2026-11-15 | `main`'e doğrudan push yok; branch + PR. Commit/PR'larda AI imzası yok, yazar EmirhanAk6 | Değişiklik geçmişini düzenli ve tek elden tutmak | aktif | git akışı |
| 2026-11-15 | Backend `api` → `services` → `sources` katmanlarına ayrıldı, arayüz yalnızca `/api/v1` JSON GET uçlarını kullanır (PR #2) | Tek dosyalık yapıyı test edilebilir ve genişletilebilir hale getirmek | aktif | `app/` |
| 2026-11-15 | Geçmiş verisi için opsiyonel PostgreSQL 17 (Docker) + SQLAlchemy 2 + Alembic (PR #4) | Günlük kayıt ve trend analizi; DB yokken panel yine çalışsın | aktif | `app/db/`, `migrations/`, `docker-compose.yml` |
| 2026-11-15 | PostgreSQL host portu 5433 (PR #5) | 5432 yerel PostgreSQL ile çakışıyordu | değiştirildi | `docker-compose.yml`, `.env` |
| 2026-11-15 | PostgreSQL host portu 15432 (`POSTGRES_PORT`), yalnızca `127.0.0.1` | 5433 de yerel kurulumlarla çakıştı | aktif | `docker-compose.yml`, `.env` |
| 2026-11-15 | jQuery paneli yerine React 19 + Vite + TypeScript arayüzü; eski `/api/*` uçları kaldırıldı (PR #6) | Bakımı kolay, tipli ve test edilebilir arayüz | aktif | `frontend/`, `app/main.py` |
| 2026-11-16 | Oyuncu pozisyonları NBA `PlayerIndex`'ten alınır (PR #8) | Yahoo'ya bağlı olmadan tüm oyuncular için pozisyon | aktif | `app/sources/nba_stats.py`, oyuncu tablosu, takas penceresi |
| 2026-11-16 | Hedef yapı çok kullanıcılı: her kullanıcı kendi Yahoo hesabını bağlar, yalnızca kendi liglerine erişir; takas senaryoları ve serbest oyuncular kullanıcının kendi ligine göre gösterilir | Panelin başka kullanıcılar tarafından kendi hesaplarıyla kullanılabilmesi; geliştiricinin Yahoo hesabının paylaşılmaması | aktif | Yahoo kimlik doğrulama, oturum yönetimi, önbellekler, veritabanı, barındırma |

## Kullanım kuralları

- Yeni kararları tarih ve kısa gerekçeyle ekleyin.
- Bir karar değiştiğinde eski kaydı sessizce silmeyin; durumunu değiştirin ve yeni kararı ayrı kayıt olarak ekleyin.
- `Durum` alanında `aktif`, `değiştirildi`, `iptal edildi` veya `tamamlandı` gibi açık ifadeler kullanın.
- Yalnızca gelecekte tekrar bilinmesi gereken kararları kaydedin.
