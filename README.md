# Fantazi Panel (Fantasy Analyzer)

Yahoo Fantasy Basketball (H2H kategori) ligleri için analiz paneli. NBA istatistiklerinden oyuncu Z-skorları,
kalan sezon (ROS) tahmini, takım karşılaştırması, haftalık eşleşme skorları, takas analizi ve takas önerileri üretir.

**Canlı site:** https://fantasy-analyzer-z6hs.onrender.com: başlangıç sayfasında bir Yahoo lig ID'si gir,
panel o ligle açılır (`?lig=ID`). Sadece herkese açık (public) ligler açılabilir.

## Özellikler

- **Oyuncular:** Z-skor (9 standart kategori; ligin kategorileri farklıysa otomatik okunur), maç başı / son 15 gün / kalan sezon görünümleri,
  punt, kategori filtreleri, sakatlık durumu ve dönüş tahmini, maç kayıtları
- **Kalan sezon tahmini:** kalan takvim, sakatlıkla kaçacak maçlar ve oyuncunun geçmişten hesaplanan oynama oranıyla
- **Beklenen ortalama:** sezona az maçla başlayan oyuncularda bu sezon ile geçen sezonun harmanı
- **Lig karşılaştırması:** takımların kategori toplamları ve sıraları, kadro sınırı ve sakat dahil etme seçenekleri
- **Eşleşmeler:** haftalık skorlar (maç sürerken canlı), kalan maçlara göre tahmini sonuç ve kazanma ihtimali
- **Karşılaştır:** iki takımın kategori kategori düellosu ve tüm lige karşı durum
- **Takvim:** kadronun bu hafta ve gelecek hafta maçları, back-to-back'ler, boş kalan yerler; lig ve NBA takımlarının maç sayıları
- **Takas analizi:** A/B karşılaştırması, takas sonrası takımın lig durumu
- **Takas önerileri:** kategori önceliklerine (Öncelikli / Normal / Punt) göre 1-1 … 3-3 takaslar, rakip için değer dengesi ve kabul ihtimali
- **Serbest oyuncu:** bu hafta ya da gelecek hafta için "X'i bırak, Y'yi al" önerileri, maç farkı ve kategori kazanma ihtimallerine etkisi
- **Takas karnesi:** gerçekleşen takasların bugüne kadarki sonucu, iki tarafın aldığı oyuncuların toplamlarıyla
- **Paylaşım kartı:** takası ya da biten oylamanın sonucunu tek görsel olarak paylaşma
- **Takas oylaması:** lig üyelerine kişisel linkler, gizli oy, kademeli geçme kuralı, yönetim paneli
- **Telegram bildirimleri:** oylama açılınca, süresi dolarken, bitince ve oyuncun sakatlanınca
- Açık/koyu tema, telefon ve masaüstü için ayrı yerleşim

## Mimari

```
Bilgisayar (baslat.bat)               Supabase (PostgreSQL)        Render (herkese açık site)
Yahoo + NBA + ESPN verisini    ──►    hazır veriyi saklar   ◄──    sadece okur, gösterir
15 dk'da bir hesaplar, gönderir
```

Yahoo girişi ve çerezler bilgisayarda kalır, buluta gitmez. Yayın kurulumu: [`YAYIN.md`](YAYIN.md).

| Katman | Teknoloji |
|---|---|
| Backend | Python, FastAPI, pandas (`app/api` → `app/services` → `app/sources`) |
| Veri kaynakları | `nba_api` (stats.nba.com), ESPN (sakatlık), Yahoo Fantasy (API / sayfa okuma) |
| Veritabanı | PostgreSQL 17 (Docker), SQLAlchemy 2, Alembic (opsiyonel) |
| Arayüz | React 19, Vite, TypeScript, TanStack Query, Bootstrap 5.3, Recharts |
| Yayın | Render (Docker) + Supabase |

## Kurulum (yerel)

Gerekenler: Python 3.11+, Node.js LTS, isteğe bağlı Docker.

```bash
pip install -r requirements.txt
cp .env.example .env                      # şifreleri doldur
docker compose up -d                      # PostgreSQL (opsiyonel)
python -m app.db.migrate
python -m app.sources.yahoo_bot --login   # Yahoo girişi (çerez)
cd frontend && npm install && npm run build && cd ..
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --proxy-headers
```

Windows'ta tüm bunları `baslat.bat` yapar. Panel: http://localhost:8000 (ilk açılışta şifre konsola yazılır),
API dokümanı: http://localhost:8000/api/docs

Yahoo API (opsiyonel): `yahoo_config.example.json` → `yahoo_config.json`, sonra `python -m app.sources.yahoo_client`.

## Geliştirme

```bash
cd frontend && npm run dev          # http://localhost:5173, /api → 8000
python -m pytest                    # backend testleri (internet gerekmez)
cd frontend && npm test             # arayüz testleri (vitest)
cd frontend && npm run typecheck
```

Şema değişikliği: `app/db/models.py` → `python -m alembic revision --autogenerate -m "..."` → `python -m app.db.migrate`

## API

`/api/v1` altında JSON uçları: oyuncular, ligler, kadrolar, takımlar, eşleşmeler, geçmiş, maç kayıtları ve takas oylaması.
Ayrıntılı liste `/api/docs` adresinde (yayındaki sitede kapalı).

## Güvenlik notları

- `.env`, `yahoo_config.json`, `yahoo_token.json`, `yahoo_cookies.json` ve benzeri yerel dosyalar commit'lenmez.
- Yerel sunucu sadece `127.0.0.1`'e açılır; dışarıdan erişim Tailscale üzerinden.
- Yayın modunda şifre yoktur, sadece okuma (ve sınırlı lig isteği / güncelleme / oylama) yapılır; dış kaynaklara bağlanılmaz.
