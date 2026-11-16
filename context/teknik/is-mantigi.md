# İş Mantığı

Bu dosya panelin hesaplama ve veri akışı kurallarını açıklar. İlgili servis (`players`, `rosters`, `names`, `cache`, `history`, `season`) değiştirilirken okunur ve davranış değişirse güncellenir.

## Z-skor

- Ortalama/std sadece 15+ dk oynayan havuzdan hesaplanır, skor herkese uygulanır.
- TOV ters çevrilir.
- FG%/FT% için hacim ağırlıklı "impact" kullanılır (FGM − FGA × lig ort.).

## ROS (kalan sezon) tahmini

- Kalan maç = 82 − takımın maçı; × oynama oranı; sakatlıkla kaçacak maçlar düşülür.
- Sezon ortalaması ile son 15 gün harmanlanır (form ağırlığı en fazla 0.4, 5 maçta tam ağırlık).

## Kadro kaynağı sırası

Yahoo API → Yahoo sayfaları (çerez) → `league_rosters.json` (sadece varsayılan lig) → veritabanındaki son kayıt.
API hata verirse 10 dk devre dışı kalır. Eşleşmeler de önce Yahoo API, olmazsa Yahoo sayfalarından okunur.

## İsim eşleştirme (Yahoo ↔ NBA)

- `norm()` (aksan, nokta, Jr./III temizliği) ve `short_key()` (baş harf kısaltması).
- Eşleşmeyenler `/api/v1/leagues/{id}/teams` yanıtında `unmatched` olarak döner.

## Önbellekler (bellekte)

İstatistik 10 dk, sakatlık 30 dk, kadro 5 dk, eşleşme 2 dk, lig listesi 10 dk.

## Kayıt (snapshot)

- Günde bir satır; aynı gün tekrar çalışırsa güncellenir (upsert).
- Bölümler ayrı işlemdir, biri hata verirse diğerleri kaydedilir.
- Takım kimliği `(league_id, yahoo_team_id)`; isim değişse de geçmiş korunur.
- Eşleşmeler hafta boyunca güncellenir.

## Sezon

Ekim ve sonrası yeni sezon sayılır (ör. Kasım 2026 → "2026-27"). Normal sezon bitişi ~12 Nisan.
