# Proje Özeti

Bu dosya projenin ne olduğunu, neden var olduğunu, kapsamını ve mevcut durumunu açıklar.

## Projenin adı

Fantasy Analyzer (Fantazi Panel) — GitHub: `EmirhanAk6/fantasy-analyzer`

## Kısa tanım

Yahoo Fantasy Basketball (9 kategori, H2H) ligleri için kişisel analiz paneli. NBA istatistiklerinden oyuncu Z-skorları, kalan sezon (ROS) tahmini, son 15 gün formu, sakatlık etkisi, fantazi takım karşılaştırması, takas değerlendirmesi ve haftalık eşleşme skorları üretir.

## Ana amaç

Oyuncu istatistiklerine ve lig verilerine tek yerden erişip takas ve kadro kararlarını sayısal olarak değerlendirebilmek.

Hedef yapı çok kullanıcılıdır: siteye giren her kullanıcı kendi Yahoo hesabını bağlar, yalnızca kendi liglerine erişir; kendi ligleri için takas senaryolarını ve serbest oyuncuları (free agent) görür. Ayrıntı: `hedefler.md`.

## Kapsama dahil olanlar

- Oyuncu tablosu: Z-skor, ROS, form, sakatlık, pozisyon, serbest oyuncu filtresi, punt seçenekleri
- Takas penceresi: iki takımın kadrosundan oyuncu seçip kategori bazında etki
- Haftalık eşleşmeler ve takım karşılaştırması
- Lig/takım/kadro, oyuncu istatistiği, sakatlık ve eşleşme geçmişinin günlük kaydı (opsiyonel PostgreSQL)

## Kapsam dışında kalanlar

- Yahoo'ya yazma işlemleri (takas teklifi gönderme, kadro değiştirme): API yalnızca GET uçlarından oluşur.
- Bir kullanıcının başka bir kullanıcının Yahoo hesabına veya liglerine erişmesi.

## Mevcut durum

- Şu an tek kullanıcılı (çok kullanıcılı yapıya henüz geçilmedi); sunucu yerelde (Windows) çalışır, dışarıdan erişim Tailscale üzerinden. Sunucu ve yalnızca `127.0.0.1`'e bağlanır, Basic Auth ile korunur.
- Yol haritasının üç aşaması tamamlandı (ayrıntı: `hedefler.md`).
- Bilinen eksikler:
  - `requirements.txt` sürüm sabitlemiyor.
  - `frontend/tsconfig.tsbuildinfo` derleme çıktısı ama repoda; `npm run typecheck` her seferinde değiştirir. Commit'e katılmamalı, ileride `.gitignore`'a alınmalı.
  - Yahoo sayfa ayrıştırması (`app/sources/yahoo_web.py`) sınıf adlarına değil içeriğe dayanır, ama Yahoo arayüz değişikliklerinde yine bozulabilir.
  - Arayüz "Sunucuya ulaşılamadı." mesajını yalnızca backend'e hiç bağlanılamadığında (sunucu kapalı, bilgisayar uykuda, Tailscale kopuk) gösterir.

## Önemli konumlar

- `app/` – backend (ayrıntı: `teknik/mimari.md`)
- `frontend/` – React arayüzü; derleme çıktısı `frontend/dist` FastAPI tarafından sunulur
- `migrations/` – Alembic migration'ları
- `tests/` – pytest testleri
- `baslat.bat` – Windows'ta veritabanını, arayüz derlemesini ve sunucuyu başlatır
