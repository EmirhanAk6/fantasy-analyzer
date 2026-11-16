# Kurallar ve Sınırlar

Bu dosya projede her zaman dikkate alınması gereken kalıcı kuralları, sınırları ve yasakları içerir.

## Zorunlu kurallar

### Kod ve mimari

- Kod içi yorumlar ve kullanıcıya görünen metinler Türkçe; değişken/fonksiyon adları İngilizce.
- Katman sırası: `api` → `services` → `sources`. Üst katman alttakini çağırır, tersi olmaz.
- Hesaplama mantığı `services/`'te kalır; router'lar sadece parametre alıp servis çağırır.
- Yeni uçlar `/api/v1` altına eklenir, yanıt modeli `app/schemas.py`'ye ve karşılığı `frontend/src/api/types.ts`'ye eklenir. `/api/` yanıtları `no-store`.
- `app/` içinde yol için `Path("...")` kullanılmaz; `app/config.py`'deki sabitler kullanılır.
- Arayüz hesapları (`frontend/src/lib/`) saf fonksiyon olarak yazılır ve test edilir; bileşenler sadece gösterir.
- Dış kaynak (Yahoo, ESPN, nba_api) hata verirse panel çökmemeli: boş veri / hata alanı döndürülür. Hatayı yutan `except` en azından hatayı yazdırmalı (`print`).
- Veritabanı opsiyoneldir: `DATABASE_URL` yoksa veya DB kapalıysa canlı uçlar çalışmaya devam etmeli.
- Şema yalnızca Alembic migration'larıyla değişir; `create_all` sadece testlerde.

### Test

- Davranış değişikliğinde `tests/` güncellenir, `python -m pytest` geçmeli.
- Testler internete ve yereldeki gerçek dosyalara (`league_rosters.json`, `league_id.txt`, `yahoo_config.json` ...) bağlı olmamalı: yeni dış kaynak fonksiyonu `tests/conftest.py`'de sahtesiyle, yeni yerel dosya yolu `tmp_path`'e yönlendirilir.

### Git

- `main`'e doğrudan push yok; değişiklikler branch + PR ile.
- Commit mesajlarına, PR açıklamalarına ve koda Claude/AI imzası eklenmez (`Co-Authored-By: Claude`, "Generated with Claude Code" vb.). Commit yazarı: EmirhanAk6.
- `frontend/dist`, `node_modules` ve `frontend/tsconfig.tsbuildinfo` değişiklikleri commit'lenmez.

## Yapılmaması gerekenler

- Sunucunun host'unu `0.0.0.0` yapmak; sunucu sadece `127.0.0.1`'e bağlanır.
- Arayüze CDN eklemek; CSP yalnızca `'self'` script'ine izin verir, paketler npm ile kurulur. `/api/docs` için ayrı, gevşek CSP (`DOCS_CSP`) vardır.
- PostgreSQL portunu `127.0.0.1` dışına açmak.
- Hatayı sessizce yutmak.

## Bütçe, süre ve kaynak sınırları

- Ücretsiz/açık veri kaynakları kullanılır: `nba_api` (stats.nba.com), ESPN public API, Yahoo Fantasy (API veya giriş çerezi).
- Sunucu kullanıcının kendi Windows bilgisayarında çalışır; bilgisayar kapalı veya uykudayken panel erişilemez.

## Hukuki, güvenlik ve gizlilik sınırları

- Şu gizli/yerel dosyalar asla commit'lenmez, sunulmaz ve içerikleri bağlam dosyalarına yazılmaz: `.env`, `yahoo_config.json`, `yahoo_token.json`, `yahoo_cookies.json`, `league_id.txt`, `league_rosters.json`, `chrome_profile/`, `debug_matchup.html`.
- Panel Basic Auth ile korunur; şifre `.env` içinde tutulur (`app/security.py`).

## Kullanıcı onayı gerektiren işlemler

- PR'ı `main`'e birleştirmek.
- Veritabanı verisini silmek veya `docker compose down -v` gibi volume silen komutlar.
- Gizli dosyaları (`.env`, Yahoo token/çerezleri) değiştirmek veya yeniden oluşturmak.
