# Hedefler

Bu dosya projenin aktif hedeflerini, önceliklerini ve başarı ölçütlerini içerir.

## Aktif hedefler

### Çok kullanıcılı yapı (2026-11-16)

Siteye giren her kullanıcı:

- kendi Yahoo hesabını bağlar (Yahoo OAuth),
- yalnızca kendi liglerine erişir ve ligleri arasında geçiş yapar,
- kendi ligi için takas senaryolarını görür,
- kendi ligindeki serbest oyunculara (free agent) bakar.

Bir kullanıcı başka bir kullanıcının hesabına, token'ına veya lig verisine erişemez.

## Öncelik sırası

1. Çok kullanıcılı yapı (tek aktif hedef).

## Başarı ölçütleri

- Dış kaynak (Yahoo, ESPN, nba_api) hata verse de panel çökmez; hata alanı gösterir.
- İki farklı Yahoo hesabıyla giriş yapan iki kullanıcı yalnızca kendi liglerini, takas senaryolarını ve serbest oyuncularını görür.
- `python -m pytest`, `npm test` ve `npm run typecheck` her PR'da geçer.

## Zaman sınırları

- NBA normal sezonu ~12 Nisan'da biter; sezon içi özellikler bu tarihe kadar değer taşır.

## Tamamlanan veya geçerliliğini yitiren hedefler

| Tarih | Hedef | Durum |
|---|---|---|
| 2026-11-15 | 1. aşama: backend katmanları + `/api/v1` JSON GET uçları | tamamlandı |
| 2026-11-15 | 2. aşama: PostgreSQL (SQLAlchemy + Alembic) ile günlük istatistik, lig/takım/kadro, eşleşme ve sakatlık geçmişi | tamamlandı |
| 2026-11-15 | 3. aşama: React + Vite + TypeScript arayüzü (eski `index.html` ve eski `/api/*` uçları kaldırıldı) | tamamlandı |
