# Fantasy Analyzer (Fantazi Panel)

## Özet
Yahoo Fantasy Basketball (9 kategori, H2H) ligleri için kişisel analiz paneli.
NBA istatistiklerinden oyuncu Z-skorları, kalan sezon (ROS) tahmini, son 15 gün formu,
sakatlık etkisi, fantazi takım karşılaştırması ve haftalık eşleşme skorları üretir.
Tek kullanıcılı; sunucu yerelde (Windows) çalışır, dışarıdan erişim Tailscale üzerinden.

## Teknolojiler
- Backend: Python, FastAPI + uvicorn, pandas
- Veri kaynakları:
  - `nba_api` → oyuncu/takım istatistikleri (stats.nba.com)
  - ESPN public API → sakatlık raporu
  - Yahoo Fantasy → API (OAuth2) veya giriş çerezleriyle sayfa okuma (requests + BeautifulSoup)
  - Selenium (Chrome) → sadece Yahoo girişi / çerez alma
- Frontend: tek dosya `index.html` (Bootstrap 5.3, jQuery 3.7, DataTables 1.13, CDN'den)

## Dosyalar
- `main.py` – FastAPI uygulaması: tüm `/api/*` endpoint'leri, Z-skor/ROS/form hesapları, sakatlık, önbellekler
- `security.py` – Basic Auth middleware, hatalı deneme kilidi, güvenlik başlıkları (CSP dahil), `.env` yönetimi
- `yahoo_client.py` – Yahoo OAuth2 istemcisi (token yenileme, XML → ElementTree)
- `yahoo_league.py` – API üzerinden puan durumu, kadrolar, scoreboard
- `yahoo_web.py` – API onayı olmadan, çerezlerle Yahoo sayfalarını ayrıştırma (ligler, kadrolar, eşleşmeler)
- `yahoo_bot.py` – Selenium ile giriş; çerezleri kaydeder, isteğe bağlı `league_rosters.json` üretir
- `index.html` – panel arayüzü; sekmeler: Oyuncular, Eşleşmeler, Karşılaştır
- `fetch_stats.py` – bağımsız eski deneme scripti, uygulama kullanmıyor
- `baslat.bat` – Windows'ta sunucuyu başlatır

## Komutlar
- Kurulum: `pip install -r requirements.txt`
- Yahoo girişi (çerez): `python yahoo_bot.py --login`
- Yahoo API kurulumu (opsiyonel): `python yahoo_client.py`
- Çalıştır: `baslat.bat` veya `python -m uvicorn main:app --host 127.0.0.1 --port 8000 --proxy-headers`
- Panel: http://localhost:8000 (ilk açılışta şifre konsola yazılır)
- Test yok; değişiklikleri sunucuyu çalıştırıp panelden kontrol et.

## API Endpoint'leri
- `GET /` – index.html (klasördeki başka hiçbir dosya sunulmaz)
- `GET /api/stats?league_id=` – oyuncu tablosu (Z, ROS, L15, sakatlık, sahip takım)
- `GET /api/teams?exclude_injured=&league_id=` – fantazi takım toplamları ve kategori sıralamaları
- `GET /api/matchups?league_id=&week=` – haftalık eşleşmeler
- `GET /api/leagues` – hesabın NBA ligleri
- `GET /api/config` – varsayılan lig ID

## Önemli Mantık
- **Z-skor:** Ortalama/std sadece 15+ dk oynayan havuzdan hesaplanır, skor herkese uygulanır.
  TOV ters çevrilir. FG%/FT% için hacim ağırlıklı "impact" kullanılır (FGM − FGA × lig ort.).
- **ROS tahmini:** kalan maç = 82 − takımın maçı; × oynama oranı; sakatlıkla kaçacak maçlar düşülür.
  Sezon ortalaması ile son 15 gün harmanlanır (form ağırlığı en fazla 0.4, 5 maçta tam ağırlık).
- **Kadro kaynağı sırası:** Yahoo API → Yahoo sayfaları (çerez) → `league_rosters.json` (sadece varsayılan lig).
  API hata verirse 10 dk devre dışı kalır.
- **İsim eşleştirme (Yahoo ↔ NBA):** `norm()` (aksan, nokta, Jr./III temizliği) ve `short_key()` (baş harf kısaltması).
  Eşleşmeyenler `/api/teams` yanıtında `unmatched` olarak döner.
- **Önbellekler (bellekte):** istatistik 10 dk, sakatlık 30 dk, kadro 5 dk, eşleşme 2 dk, lig listesi 10 dk.
- **Sezon:** Ekim ve sonrası yeni sezon sayılır (ör. Kasım 2026 → "2026-27"). Normal sezon bitişi ~12 Nisan.

## Kurallar
- Kod içi yorumlar ve kullanıcıya görünen metinler Türkçe; değişken/fonksiyon adları İngilizce.
- Gizli/yerel dosyalar asla commit'lenmez ve sunulmaz: `.env`, `yahoo_config.json`, `yahoo_token.json`,
  `yahoo_cookies.json`, `league_id.txt`, `league_rosters.json`, `chrome_profile/`, `debug_matchup.html`.
- Sunucu sadece `127.0.0.1`'e bağlanır; host'u `0.0.0.0` yapma.
- Yeni CDN kaynağı eklenirse `security.py` içindeki CSP'yi de güncelle, yoksa tarayıcı engeller.
- Dış kaynak (Yahoo, ESPN, nba_api) hata verirse panel çökmemeli: boş veri / hata alanı döndür.
- `/api/` yanıtları `no-store`; yeni endpoint'ler de `/api/` altında olmalı.
- main'e doğrudan push yok; değişiklikler branch + PR ile.
- Commit mesajlarına, PR açıklamalarına ve koda Claude/AI imzası ekleme (`Co-Authored-By: Claude`, "Generated with Claude Code" vb.). Commit yazarı: EmirhanAk6.

## Bilinen Eksikler / Notlar
- `yahoo_client.py` hata mesajı `yahoo_config.example.json` dosyasından bahsediyor ama repo'da yok.
- `requirements.txt` sürüm sabitlemiyor.
- Yahoo sayfa ayrıştırması (`yahoo_web.py`) sınıf adlarına değil içeriğe dayanır, ama Yahoo arayüz değişikliklerinde yine bozulabilir.
- Yapılacaklar ve fikirler: `IDEAS.md` (oluşturulduğunda).
