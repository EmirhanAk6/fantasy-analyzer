# Fantasy Analyzer (Fantazi Panel)

## Özet
Yahoo Fantasy Basketball (H2H kategori) ligleri için kişisel analiz paneli. Standart 9 kategori; ligin kategorileri farklıysa
(ör. 3PT%, DD) eşleşme sayfasından otomatik okunur.
NBA istatistiklerinden oyuncu Z-skorları, kalan sezon (ROS) tahmini, son 15 gün formu,
sakatlık etkisi, fantazi takım karşılaştırması ve haftalık eşleşme skorları üretir.
Tek kullanıcılı; sunucu yerelde (Windows) çalışır, dışarıdan erişim Tailscale üzerinden.
Ayrıca herkese açık, şifresiz bir site var (Render + Supabase, bkz. `YAYIN.md`): başlangıç sayfasında lig ID'si girilir, panel o ligle açılır
(`?lig=ID`). Yayıncının ligi (DÜZGÜN LİG, 37808) listelenmez; öne çıkan ligler isteğe bağlı (`PUBLISH_FEATURED_LEAGUE_ID`). Ziyaretçinin açtığı lig kuyruğa yazılır, bilgisayardaki yayıncı Yahoo'dan okuyabiliyorsa (herkese açık lig) gönderir.

## Teknolojiler
- Backend: Python, FastAPI + uvicorn, pandas
- Veri kaynakları:
  - `nba_api` → oyuncu/takım istatistikleri, NBA kadro listesi ve pozisyonlar (`PlayerIndex`: G, F, C, G-F ...), maç kayıtları (kutu skorlar) ve sezon takvimi (stats.nba.com)
  - ESPN public API → sakatlık raporu
  - Yahoo Fantasy → API (OAuth2) veya giriş çerezleriyle sayfa okuma (requests + BeautifulSoup)
  - Yahoo "redzone" JSON'u (`pub-api.fantasysports.yahoo.com/fantasy/v3/redzone/nba`) + canlı maç akışı
    (`relay-stream.sports.yahoo.com/nba/plays-{ev sahibi takım}.txt`) → içinde bulunulan haftanın eşleşmeleri
  - Selenium (Chrome) → sadece Yahoo girişi / çerez alma
- Veritabanı: PostgreSQL 17 (Docker), SQLAlchemy 2 + Alembic, sürücü psycopg 3. Opsiyonel: `DATABASE_URL` yoksa panel veritabanısız çalışır.
- Frontend: React 19 + Vite + TypeScript (`frontend/`), TanStack Query, Bootstrap 5.3 CSS (npm), Recharts.
  Tema `frontend/src/theme.css`: açık/koyu (`html[data-bs-theme]`, `lib/theme.ts`, `fp.theme`; yoksa sistem tercihi), teal vurgu (`--fp-accent`,
  `.btn-accent`), Z ısı tonları (`.fp-heat-*`, `stats.heatClass`), yazı tipleri Inter + Barlow Condensed (`@fontsource`, npm; CSP yüzünden CDN yok).
  Sabit koyu sınıflar (`bg-dark`, `table-dark`, `text-white`, `btn-outline-light`) kullanılmaz: renkler tema değişkenlerinden.
  Derleme çıktısı `frontend/dist` FastAPI tarafından sunulur; CDN kullanılmaz.

## Mimari
Katmanlar: `api` (HTTP) → `services` (hesaplama, önbellek) → `sources` (dış kaynaklar). Üst katman alttakini çağırır, tersi olmaz.

- `app/main.py` – FastAPI uygulaması: güvenlik middleware'i, API router'ı, `/` + `/assets` (frontend/dist)
- `app/config.py` – tüm sabitler, kategori listeleri, önbellek süreleri, yerel dosya yolları
- `app/security.py` – Basic Auth, hatalı deneme kilidi, güvenlik başlıkları (CSP dahil), `.env` yönetimi
- `app/schemas.py` – `/api/v1` yanıt modelleri (Pydantic)
- `app/api/v1.py` – JSON GET uçları (arayüzün kullandığı tek API)
- `app/services/` – `players` (Z-skor, ROS, form tablosu; `apply_categories` lige göre toplam Z), `availability` (oynama oranı, kalan sezon maç tahmini), `categories` (ligin kategorileri), `injuries`, `rosters` (kaynak sırası + varsayılan lig + DB yedeği),
  `teams` (takım toplamları), `matchups`, `leagues`, `season`, `names` (isim eşleştirme), `cache` (TTLCache)
- `app/db/` – `session` (bağlantı, `DATABASE_URL`), `models` (tablolar), `queries` (okuma), `upsert`, `migrate` (CLI)
- `app/services/game_logs.py` – bu sezonun kutu skorları (`nba_stats.player_box_scores`, tek çağrı; oynama oranı da kullanır), oyuncu başına son maçlar
  (takımı oynayıp oyuncunun çıkmadığı maçlar da 0 istatistik + `dnp`; takım maçları kutu skorlardaki takım arkadaşlarından, takas olduysa
  her takım kendi döneminde; `limit` oynadığı maç sayısıdır, aradaki oynamadığı maçlar ayrıca gelir (`limit_rows`); arayüzde art arda
  oynamadığı maçlar tek satır "N maç oynamadı" (`lib/games.ts gameItems`), renksiz)
  Gün gün maçlar (`games_between`, `GET /games`): sadece biten maçlar (`finished`: WL belli), skor = oyuncu sayılarının toplamı. Yayında her gün
  ayrı ortak kayıt (`box:YYYY-AA-GG` + gün listesi `box:days`), yani sadece yeni gün gönderilir. Arayüz: `lib/boxDays.ts`, `views/GamesView` (`#maclar`:
  "Maç maç" kutu skorlar / "Günün istatistikleri" sıralanabilir tek tablo; `fp.gamesMode`, `fp.gamesFilter`, takım seçimi `fp.suggestTeam`) ve
  Takvim → Kadrom'da oynanan maç hücresi (sayı/ribaund/asist; basınca `components/GameLine` satırın altında)
- `app/services/schedule.py` – NBA sezon takvimi (`nba_stats.season_games`, maç başına `[tarih ABD Doğu, ev, deplasman, başlangıç UTC]`, 24 saat önbellek;
  yayında ortak kayıt `schedule`). Hafta, diziliş ve boş yer hesabı arayüzde: `lib/schedule.ts`
- `app/services/trades.py` – takas karnesi: takaslar ve zamanları Yahoo işlem sayfasından (`yahoo_web.league_trades`, vetolar hariç; `at` UTC, `date` ABD Doğu günü),
  lig başına `trades` kaydıyla yayına (okunamazsa yayındaki kayıt kalır); takas sonrası toplamlar `season_games`'ten. Arayüz: `lib/tradeReport.ts`, `views/TradeReportView` (`#takas-karnesi`;
  Toplam / Ortalama anahtarı `fp.reportMode`, ortalama = oyuncuların maç başı değerlerinin toplamı; genel skor ve "önde" yazılmaz)
- `app/services/positions.py` – oyuncuların Yahoo'da oynayabildiği pozisyonlar (`yahoo_web.player_positions`: `/nba/{lig}/players?status=ALL&count=N`, sayfa başına 25; 24 saat önbellek)
- `app/services/votes.py` – takas oylaması (kişisel linkler, oylamalar, tek oy, bitiş kuralı); tablolar `league_managers`, `trade_polls`, `poll_votes`
- `app/services/history.py` – günlük kayıt (oyuncu istatistikleri, sakatlıklar, lig/takım/kadro, eşleşmeler) + arka plan zamanlayıcı
- `app/snapshot.py` – elle kayıt CLI'ı
- Yayın: `app/services/publish.py` (yayıncı: bilgisayardaki panel `PUBLISH_LEAGUE_ID`'deki ligleri (virgülle ayrılmış) `PUBLISH_DATABASE_URL`'e 15 dk'da bir,
  sadece değişenleri gönderir + `PublishScheduler`; oyuncu tablosu ve geçmiş liglerden bağımsız, `PUBLISH_SHARED_ID` (`_ortak`) altında bir kez;
  ortak kayıtta oyuncu tablosundaki herkesin son 10 maçı `game_logs` ve tüm sezonu `season_games` (sıkıştırılmış: `cols` + satır dizileri); her lig için kadro, lig adı, eşleşmeler;
  geçmiş haftalar hafta bittikten sonra eşleşme sayfasından bir kez kesin sonuçla gönderilir ve `matchups:final:N` ile işaretlenir (işaretli hafta bir daha çekilmez), işaret yoksa (hafta sürerken gönderilen son durum) üzerine yazılır; turda lig başına en fazla `PAST_WEEKS_PER_RUN` (3) hafta, biri okunamazsa o lig için tur durur, kalanlar sonraki turlarda), `app/publish.py` (CLI, `--remove LIG_ID`), `app/db/published.py` (`published_data` tablosu, içerik hash'i),
  `app/services/public.py` (yayın modu: `PUBLIC_LEAGUE_ID` ayarlıysa players/rosters/leagues/matchups servisleri ve geçmiş uçları
  veriyi sadece bu tablodan okur; dış kaynağa hiç gidilmez; `"league"` kaydı olan her lig yayındadır, `featured` olanlar (`PUBLISH_FEATURED_LEAGUE_ID`) başlangıç sayfasında/menüde listelenir,
  `PUBLIC_LEAGUE_ID` yayın modunu açar ve dışarı verilmez). Lig istekleri: `app/db/requests.py` (`league_requests` tablosu: pending/ready/error),
  site `POST /api/v1/league-requests` ile yazar (adres/kuyruk/toplam sınırlı), yayıncı `process_requests()` ile 20 sn'de bir işler;
  son 7 günde açılan istenmiş ligler 15 dk'lık gönderime katılır.
  Gönderimde hata veren lig için lig sayfasına bakılır (`yahoo_web.league_exists`, 404 → `NotFound`); art arda 2 gönderimde
  (`LEAGUE_MISSING_LIMIT`) bulunamazsa ziyaretçi ligi yayından kalkar ve isteği `error` olur, `PUBLISH_LEAGUE_ID` ligi 24 saat atlanır.
  İstek işlenirken kadro canlı kaynaktan (Yahoo) gelmeli; yedek kaynak (eski DB kaydı) ligi açılmış saymaz.
  "Güncelle" düğmesi: `app/db/refreshes.py` (`league_refreshes`: idle/pending/error + `refreshed_at` = Yahoo'dan son başarılı okuma;
  `publisher_status`: yayıncı dakikada bir "açığım" yazar, 3 dk haber yoksa kapalı sayılır; zamanlar veritabanı saatiyle). Site
  `POST /leagues/{id}/refresh` ile yazar (lig başına 2 dk ara, adres/kuyruk sınırlı), yayıncı `process_refreshes()` ile kadro ve eşleşme
  önbelleğini atlayıp yeniden okur; veri yedek kaynaktan (dosya/DB) geldiyse gönderilmez, hata yazılır. NBA istatistikleri 15 dk düzeninde kalır.
  Arayüz: `components/RefreshBar`, `lib/refresh.ts`. `Dockerfile` sadece Render içindir.
- `migrations/` – Alembic migration'ları; `docker-compose.yml` – PostgreSQL
- `app/sources/` – `nba_stats` (nba_api), `espn` (sakatlık), `yahoo_client` (OAuth2), `yahoo_league` (Yahoo API),
  `yahoo_web` (çerezle sayfa okuma), `yahoo_redzone` (bu haftanın eşleşmeleri, maç sürerken de), `yahoo_bot` (Selenium girişi, CLI)
- `frontend/src/` – React arayüzü:
  - `api/` (`client.ts` fetch + hata, `hooks.ts` TanStack Query, `types.ts` = `schemas.py` karşılığı)
  - `lib/` saf hesaplar (`stats.ts` görünüm/Z/punt/takas, `tradeSuggest.ts` takas önerileri, `matchups.ts` haftalık karşılaştırma, `storage.ts`) + vitest testleri
  - `components/`, `views/` (Oyuncular, Eşleşmeler, Karşılaştır, Takas Analizi, Takas Önerileri), `state.tsx` (lig, görünüm, punt, takas)
  - Yerleşim: `components/NavBar` = sol kenar menüsü (lig seçici, sekmeler, tema düğmesi); masaüstünde açılır kapanır
    (`fp.sidebarOpen`, daralınca sadece simgeler), 992 px altında üst çubuk + ☰ ile açılan çekmece
  - Ayarlar: `components/SettingsModal` (menüde "Ayarlar", `state.settingsOpen`): uzun süreli sakatları ortalamaya kat, Σ düğmesini aç/kapat, elle Σ seçimlerini sıfırla,
    kadro sınırı uygula, aktif kadro yeri. Bu tür genel seçenekler sayfalara değil buraya eklenir.
  - Görünümler hash ile: `#oyuncular`, `#eslesmeler`, `#takvim` (`views/ScheduleView`), `#maclar` (`views/GamesView`), `#karsilastir`, `#takas-analizi` (`views/TradeView`: kadro A | karşılaştırma | kadro B, kadrolar kendi içinde kayar, altta oyuncu bazında tablo `components/TradePlayers` (üstteki görünüme bağlı; kalan sezonda toplam; oyuncuya tıklanınca oyuncu penceresi = tüm sezon maçları) ve `TradeImpact`; telefonda Aldıkların / Verdiklerin / Sonuç sekmeleri + altta sabit sonuç çubuğu), `#takas-onerileri` (`views/TradeSuggestView`); oylama açık ligde `#oylama` (`views/VoteView`) ve `#yonetim` (`views/AdminView`)
  - Telefon (ısı şeridi): `components/HeatStrip` (kategori başına renkli kutucuk, kategori adı her kutucuğun içinde; yatay kaydırma yok) +
    `lib/strip.ts` (`stripValue`, `rankHeat`). 992 px altında tablolar yerine kart + şerit: Oyuncular (Z tonu, mobil sıralama seçici,
    dokununca A/B/Ayrıntı + son maçlar), lig karşılaştırması (sıra tonu), Karşılaştır, oyuncu penceresi, maç kayıtları, takas kartı, takas öneri kartı.
  - Maç kayıtları: `components/GameLog` (`GameLogTable`: masaüstünde tablo, telefonda ısı şeridi; her hücre oyuncunun maç başı
    ortalamasına göre ısı tonlu, `lib/games.ts gameHeat`; altta sezon ortalaması). Oyuncular sekmesinde satırın ▸ düğmesiyle
    altında açılır, oyuncu penceresinde (tüm sezon: `season`, düğme "Tüm sezon (N maç)") aynı bileşen; oylama ekranının kendi maç tablosu var (`PollWindows`)
  - Takas oylaması: `lib/vote.ts` (kişisel link, anlık görüntü, paket toplamı, sakatlık metinleri, veto sebepleri, lig sırası: `rankShift`/`leagueBars`),
    `components/PollCard` (tek sayfa: A'nın verdikleri, genel durum, B'nin verdikleri; üç tablo aynı ızgarada; altta yapışkan oy çubuğu),
    `components/PollWindows` (oyuncu maçları, sakatlık, lig değişimi Basit/Gelişmiş, kısaltmalar, onay/veto) ve `components/VoteWindow` (ortada açılan pencere),
    `components/OpenPollButton` (Takas Analizi'nde, yönetici). A takımı mavi, B turuncu (`.fp-side-a/.fp-side-b`, `--fp-team-a/b`).
    Bilerek yok: Z-skor, "tıkla" yazıları, oyuncu penceresinde ortalama. Görüntüde `tot` ve `league` (bütün takımların değerleri) eski oylamalarda bulunmaz:
    toplam ortalama × maçtan hesaplanır, Gelişmiş görünüm gizlenir
  - Yayın modunda lig adreste (`?lig=ID`, `urlLeague.ts` + `lib/leagueUrl.ts`); lig yoksa `views/StartView`, yayında değilse `views/LeagueRequestView`
  - Tarayıcıda hatırlananlar (`localStorage`, `fp.*`): son yer (`fp.lastPlace`: lig + sekme; adreste lig varsa o geçerli), görünüm, punt,
    takım/sakatlık filtresi, kategori eşiği (`fp.catAvgFilter`: koşul listesi `{cat, op: >=|<=, value}`, maç başı ortalamaya göre, yüzdeler 0-100, aynı kategoride ≥ ve ≤ ile aralık; `lib/catFilters.ts`), tablo sıralaması ve sayfa boyutu, karşılaştırma rakibi, son açılan ligler,
    ortalamaya katılma seçimleri (`fp.includeInjured`, `fp.manualInclusion`: Σ düğmesi açık mı, `fp.inclusion`: PLAYER_ID → katılır/katılmaz), kadro sınırı (`fp.rosterLimitOn`, `fp.rosterLimit`: lig → sayı),
    takas önerileri (`fp.suggestTeam`, `fp.suggestOpp`, `fp.untouchable`, `fp.suggestWant` (takaslamak istediklerim): lig başına; `fp.suggestPriority`: `lig|takım` → kategori → high/normal/punt; `fp.suggestMode`, `fp.suggestValueTol`: rakibin en fazla kaybedebileceği oyuncu değeri, `fp.suggestSize`: takas tipi, '' = hepsi; `fp.suggestHidden`: lig → kapatılan öneri anahtarları, en fazla 300; `fp.suggestPos`: lig → `{get, give}` istenen pozisyonlar),
    kayıtlı takaslar (`fp.savedTrades`: lig → kayıtlar, en yeni başta; `lib/savedTrades.ts`, `components/SavedTrades`, Takas Analizi'nin üstünde; Z farkı güncel verilerle, takımı değişen oyuncu uyarılır; `fp.savedTradesOpen`),
    tema (`fp.theme`), kenar menüsü (`fp.sidebarOpen`), takas oylaması (`fp.voteToken`: kişisel link anahtarı, `#oylama/ANAHTAR` adresinden alınıp adresten silinir; `fp.voteTokenPrev`: önceki link,
    yeni link reddedilirse "Kendi linkime dön"; `fp.deviceId`: rastgele cihaz kimliği; `fp.adminKey`; `fp.voteLinks`: yöneticinin ürettiği linkler, lig → takım → anahtar)
- `tests/` – pytest; dış kaynaklar `conftest.py`'de sahte verilerle değiştirilir (internet gerekmez)
- `baslat.bat` – Windows'ta sunucuyu başlatır
- `frontend/public/` – kökten sunulan simgeler ve manifest (iOS `apple-touch-icon.png`); sunucu sadece `main.ROOT_FILES` listesini verir

## Komutlar
- Kurulum: `pip install -r requirements.txt` (test için ayrıca `requirements-dev.txt`)
- Veritabanı: `.env.example` → `.env` (POSTGRES_PASSWORD, DATABASE_URL), `docker compose up -d`, `python -m app.db.migrate`
  (`baslat.bat` bunları otomatik yapar)
- Elle kayıt: `python -m app.snapshot [lig_id ...]` (sunucu açıkken 6 saatte bir otomatik)
- Yayına elle gönderme: `python -m app.publish` (ilk kurulumda `--migrate`; sunucu açıkken 15 dk'da bir otomatik)
- Ligin kadro yerlerini kontrol: `python -m app.services.roster_slots LIG_ID` (bulunamazsa ayar sayfası `debug_matchup.html`'e yazılır)
- Yahoo girişi (çerez): `python -m app.sources.yahoo_bot --login`
- Yahoo API kurulumu (opsiyonel): `yahoo_config.example.json` → `yahoo_config.json`, sonra `python -m app.sources.yahoo_client`
- Arayüz: `cd frontend && npm install && npm run build` (`baslat.bat` Node.js varsa otomatik derler)
- Arayüz geliştirme: sunucu açıkken `cd frontend && npm run dev` → http://localhost:5173 (`/api` 8000'e yönlenir)
- Çalıştır: `baslat.bat` veya `python -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --proxy-headers`
- Geliştirirken: aynı komuta `--reload` ekle. `baslat.bat` reload kullanmaz; backend kodu değişince sunucu yeniden başlatılmalı.
- Panel: http://localhost:8000 (ilk açılışta şifre konsola yazılır), API dokümanı: http://localhost:8000/api/docs
- Test: `python -m pytest` ve `cd frontend && npm test` (tip kontrolü: `npm run typecheck`)
  (backend, gerçek PostgreSQL ile: `TEST_DATABASE_URL=... python -m pytest`; yoksa SQLite)
- Şema değişikliği: `models.py`'yi düzenle → `python -m alembic revision --autogenerate -m "..."` → `python -m app.db.migrate`

## API
`/api/v1` (yeni, kaynak odaklı; hata = HTTP kodu + `{"detail": ...}`: 400/404/422, dış kaynak hatası 502, veritabanı yok 503):
- `GET /api/v1/health`, `GET /api/v1/config`
- `GET /api/v1/players?league_id=&min_minutes=&fantasy_team=&free_agents=&q=&sort=&order=&limit=&offset=` → `{total, count, items}`
- `GET /api/v1/players/{player_id}`
- `GET /api/v1/leagues/{league_id}/trades` → takas karnesi
- `GET /api/v1/games?start=&end=` → `{dates, days: [{date, games}]}` (biten maçların kutu skorları; en fazla 7 gün, `start` yoksa son maç günü)
- `GET /api/v1/schedule` → `{season, games}` (normal sezon takvimi)
- `GET /api/v1/leagues`, `GET /api/v1/leagues/{league_id}` (yayın modunda yayında değilse 404)
- Yayın modu: `GET /api/v1/league-requests/{league_id}`, `POST /api/v1/league-requests` `{"league_id": "..."}` → `{status: ready|pending|error|none, error, queue}`
- Yayın modu: `GET|POST /api/v1/leagues/{league_id}/refresh` → `{status: idle|pending|error, error, refreshed_at, retry_in, publisher_online}`
- `GET /api/v1/leagues/{league_id}/rosters | /teams | /matchups?week=`
- Geçmiş (veritabanı): `GET /api/v1/players/{id}/history?days=`, `/players/{id}/injuries`,
  `/leagues/{id}/history?days=`, `/leagues/{id}/matchups/history`
- `GET /api/v1/players/{id}/games?league_id=&limit=` → son maçlar, yeniden eskiye; `limit` oynadığı maç (en fazla 100 = tüm sezon,
  `GAME_LOG_SEASON_LIMIT`). Yayında 10'a kadar `game_logs`, üstü `season_games` kaydından (yoksa `game_logs`'a düşer)
- Takas oylaması (sadece `VOTE_LEAGUE_ID`; kişisel link `X-Vote-Token` + cihaz `X-Device-Id`, yönetici `X-Admin-Key` başlığıyla):
  `GET /api/v1/vote/me`, `GET /api/v1/polls/{id}`, `POST /api/v1/polls/{id}/vote` `{vote: approve|veto, veto_reason, reason}` (201; tekrar 409; vetoda `veto_reason` zorunlu: side_a|side_b|balance|injury|tanking|other, `other` ise `reason` da),
  yönetici (`POST /admin/polls` gövdesinde `duration_hours`; yönetici yanıtlarında `turnout`): `GET|POST /api/v1/admin/managers` (`rotate: true` → yeni anahtar, yanıtta bir kez; `reset_device: true` → cihaz bağını kaldır), `GET|POST /api/v1/admin/polls`,
  `POST /api/v1/admin/polls/{id}/cancel?league_id=`, `GET|POST /api/v1/admin/vote-rule` (`rule: null` → varsayılan),
  `GET /api/v1/admin/polls/{id}/check?league_id=` → şimdi bitse geçer mi (`passes`, sayılar yok; açık değilse 409)


## Önemli Mantık
- **Z-skor:** Ortalama/std sadece 15+ dk oynayan havuzdan hesaplanır, skor herkese uygulanır.
  TOV ters çevrilir. Oranlar (FG%, FT%, 3PT%, A/T) için hacim ağırlıklı "impact" kullanılır (pay − payda × lig oranı).
  Z her desteklenen kategori için hesaplanır (`config.ALL_CATS`: 9 standart + DD2, TD3, OREB, DREB, FGM, FTM, FG3_PCT, ATO);
  DD2/TD3 maç başı değeri toplamdan (GP'ye bölünerek).
- **Lig kategorileri:** `services/categories.py` ligin haftalık eşleşme verisindeki sütunları (`config.YAHOO_CATS` ile) iç adlara çevirir
  (6 saat önbellek; okunamazsa standart 9). `/players` ve `/leagues/{id}/teams` yanıtında `categories`; `TOTAL_Z` ve takım Z'leri bu
  kategorilerle. Arayüz `categories`'i `state.cats`'e alır (`lib/stats.ts`: `orderCats`, `RATIO`, `fmtCat`, `groupVal`; fonksiyonlar `cats` parametresi alır).
- **Takım toplamları ve sakatlar:** 3 maçtan (`LONG_INJURY_GAMES`) fazla kaçıracak sakatlar takımın Z'sine, maç başı ve kalan sezon (ROS)
  toplamlarına katılmaz; kısa süreli Out olanlar (≤3 maç) katılır. Bu varsayılan kuraldır (`services/teams.py`).
  Arayüzde değiştirilebilir (`lib/stats.ts` `Inclusion`, `countsForTeam`): genel anahtar "uzun süreli sakatları da kat" (Ayarlar) ve oyuncu bazında
  Σ düğmesi (elle seçim kuraldan önce gelir). Σ düğmesi isteğe bağlıdır (Ayarlar, `state.manualInclusionOn`; varsayılan kapalı, önceden elle seçimi olanda açık):
  kapalıyken düğme görünmez ve elle seçimler hesaba girmez ama silinmez (`activeOverrides`). Katılmayan (Σ ✗) oyuncu maç başı, ROS ve takas karşılaştırmasının hepsinden çıkar.
  Lig karşılaştırması (`LeagueTable`, oyuncu listesinden `leagueRows`), takas sonrası takım durumu (`teamTotals`/`tradeImpact`) ve
  takas A/B karşılaştırması (`views/TradeView`, `countedOnly`) aynı seçimleri kullanır; oyuncu listesi yoksa lig tablosu sunucunun toplamlarını
  (varsayılan kural) gösterir.
- **Kadro yerleri (lig ayarı):** `services/roster_slots.py` Yahoo lig ayarları sayfasından (`/nba/{id}/settings`, `yahoo_web.parse_roster_settings`:
  "Roster Positions" + "IL-eligible statuses") okur: `{active (başlangıç + BN), il (IL/IL+/IR), positions, il_statuses}`; NA yerleri sayılmaz.
  6 saat önbellek (`ROSTER_SLOTS_CACHE_SECONDS`), okunamazsa None. `/players` yanıtında `roster_slots`; yayıncı `roster_slots` kaydını
  yayında yoksa ya da 6 saatte bir gönderir (okunamazsa eski kayıt kalır, hata sayılmaz), yayın modu oradan okur.
  Arayüz `state.rosterSlots`; `state.rosterLimit` = lig için elle girilen sayı (`fp.rosterLimit`) ?? `rosterSlots.active` ?? 14 (`resetRosterLimit` lig ayarına döner).
- **Kadro sınırı (isteğe bağlı, arayüz):** "Kadro sınırı uygula" + lig başına sayı (varsayılan lig ayarındaki aktif yer, o da yoksa 14; `fp.rosterLimitOn`, `fp.rosterLimit`).
  Toplama katılan oyuncular (Σ ✓; Σ ✗ olanlar Yahoo'daki IL gibi yer kaplamaz) sınırı aşarsa fazlalık kadar en düşük Z'liler
  (punt hariç maç başı Z) çıkar (`applyRosterLimit`). Çıkan oyuncu "köprü": toplama katılan bir sakatla eşleşir (çıkanların en iyisi en geç dönecek sakatla;
  sakat yetmezse en zayıflar boşta kalır), ROS'a `GP_MISSED_INJ / GP_REMAINING` payıyla katılır; sakat yoksa hiç katılmaz. Lig tablosu (✂ rozeti) ve takas sonrası takım durumu kullanır;
  takas kartında sınırla değişenler (`limitChanges`) ve farkın sınırdan gelen kısmı (`limitEffect`, "✂ etkisi" sütunu) gösterilir.
  Takas kartında "Kim bırakılsın?": en düşük Z'li 5 adaydan (`dropCandidates`) elle seçim (`Inclusion.dropPicks`, `toggleDrop`; `fp.tradeDrops`:
  lig → takım → `{drop, keep}`). Önce ve sonra aynı seçimle hesaplanır; sadece Takas Analizi'nin takım durumunda, lig tablosu / öneriler / oylama otomatik kalır.
- **Beklenen ortalama:** bu sezon 5 maçtan (`EXPECTED_MIN_GAMES`) az oynayıp geçen sezon oynamış oyuncuda maç başı değerler
  `w·bu sezon + (1−w)·geçen sezon`, `w = (GP/5)²` (`EXP_W`; 1 maç %4 ... 4 maç %64). Oranlar harmanlanmış isabet/denemeden.
  Tablodaki maç başı sütunları (PTS, FG_PCT ...) beklenen değerdir; Z, takım toplamları, ROS ve takas bunu kullanır.
  Harmanlananlarda bu sezonun ham değerleri `<SÜTUN>_RAW` (geçmiş kaydı bunları yazar). 5+ maçta ve çaylakta değişiklik yok.
  Geçen sezon verisi `players._previous_totals` (12 saat önbellek; hata olursa harman yapılmaz).
- **Bu sezon oynamamış oyuncular:** istatistik listesi (`LeagueDashPlayerStats`) sadece maç oynamışları verir; uzun süreli sakatlar
  (ör. Aşil'den dönen DiVincenzo) ve forma giymemiş çaylaklar kadrolarda eşleşmiyordu. `nba_stats.player_index` (NBA kadroları) ile
  eksikler GP 0 satırıyla eklenir (`players.add_unplayed`); geçen sezon oynamışların ortalaması tamamen geçen sezondan (`EXP_W` 0),
  olmayanlar sıfır. Z havuzuna ve lig oranlarına girmezler (`GP > 0`); serbest oyuncu listesinde gösterilmezler, sadece bir fantazi
  takımdaysa listelenirler (`player_rows`). Kadro listesi alınamazsa pozisyonlar "-" ve eklenme yapılmaz.
- **ROS tahmini:** kalan maçlar − sakatlıkla kaçacak maçlar (ESPN dönüş tarihi), her kalan maça oynama oranı uygulanır (`GP_ROS`, `AVAILABILITY`).
  Oynama oranı `services/availability.py`: son 2 sezon + bu sezonun maç kayıtlarından (`nba_stats.player_game_logs`/`team_game_logs`)
  oyuncunun takımının oynayıp oyuncunun oynamadığı ardışık maçlar (seri). 15+ maçlık seri (`AVAIL_SERIOUS_STREAK`) ciddi sakatlık → yok sayılır;
  kısa seriler (sakatlık riski) ve tek maçlıklar (dinlenme) sayılır; bu sezon devam eden seri sayılmaz. Üç oran: back-to-back 2. gece,
  sezonun son 15 maçı (sadece geçmiş sezonlar; pencerede başlayan kapatma serileri sayılır), diğer maçlar. Geçmiş iki sezon gözlenen maça göre
  havuzlanır, lig ortalamasına 20 maçlık ağırlıkla çekilir; bu sezon geçmişi öncül alır (payı ≈ gözlenen / (gözlenen + 20)).
  Kalan takvim (`nba_stats.season_schedule`) maç maç dolaşılır: türün oranı uygulanır. Döküm sütunları `AV_*`.
  Sakatın dönüşüne kalan maç `INJ_GAMES_LEFT`: takvimden, bugünden ESPN dönüş tarihine kadar takımın maçları (tarih yoksa / sezonu
  kapattıysa / takvim yoksa null; arayüz o zaman yuvarlanmış `GP_MISSED_INJ`'e düşer, `lib/vote.ts gamesLeft`).
  Geçmiş sezonlar ve takvim 24 saat önbellek. Maç kayıtları alınamazsa yedek yöntem: oynama oranı = GP / (takım maçı − DB sakatlık
  geçmişinde Out görünen gün × günlük maç hızı), sakatsa en az PREV_GP / 82; GP_ROS = (kalan − kaçacak) × oran.
  Beklenen ortalama ile son 15 gün harmanlanır (form ağırlığı en fazla 0.4, 5 maçta tam ağırlık).
- **Pozisyonlar:** oyuncu tablosundaki `POSITION` Yahoo uygunluğudur ("PG,SG,SF"; `services/positions.py`), Yahoo'da bulunamayan ya da liste
  okunamayan oyuncuda NBA pozisyonu ("G", "F-C") kalır. Aynı ada farklı pozisyon düşerse NBA'ninki kullanılır. Yayına oyuncu tablosuyla gider.
  Arayüz `lib/positions.ts`: `positionsOf` (NBA'nin G'si PG+SG, F'si SF+PF sayılır), `startingSlots`, `assignSlots`; takas önerisi, takvim, haftalık
  tahmin ve serbest oyuncu önerisi aynı fonksiyonları kullanır.
- **Haftalık takvim (`lib/schedule.ts`):** hafta pazartesi–pazar, günler ABD Doğu saatiyle (`todayEt`). Yahoo'nun birleştirdiği haftalar
  (All-Star) ayrıca ele alınmaz. Out oyuncu dönüşüne kadarki maçları (`INJ_GAMES_LEFT`) kaçırır, Day-To-Day oynar sayılır (`gamesOut`).
  Yahoo'da IL yerinde duranlar (`ON_IL`; kadrodaki `il` listesi, `yahoo_web.parse_il`) haftalık hesapların hiçbirinde sayılmaz; aktif kadroda duran
  Out (`ON_IL` false; sezonu kapatan hariç) sıradaki maçından itibaren oynar sayılır. Serbest oyuncuda ve yer okunamadıysa (`ON_IL` null) rapora göre.
  Her gün maçı olanlar Z sırasıyla ligin başlangıç slotlarına dizilir (`lineup`); sığmayan yedekte kalır. O gün oynayabilecekler ligin aktif
  yerini (`rosterSlots.active`) aşarsa (IL'den dönen, IL'deki Day-To-Day) en düşük Z'liler dizilmez (`weekPlan` `limit`; geçmiş günlerde uygulanmaz).
  Karşılaştır'da "N maç kaldı" = şu an Out olanlar hariç en iyi diziliş (`healthyGamesLeft`); dönmesi beklenen sakatların maçı "sakatlar dönerse +N"
  olarak ayrı yazılır (`gamesText`), haftalık tahmin onları da sayar. Yahoo'nun "Remaining"i o anki dizilişe göredir, yedekler dizilmeden düşük kalır.
- **Haftalık tahmin (`lib/projection.ts`, `lib/useWeekProjection.ts`):** sadece güncel hafta. Şu anki eşleşme değeri + kadroya sığan kalan maçlar
  (`weekPlan`) × kalan sezon maç başı değeri (`X_ROS / GP_ROS`) × oynama oranı (`AV_OTHER` / `AV_B2B`; Day-To-Day ilk maçta ×0.7). Süren maç kalan süresi
  kadar sayılır (`unplayedShare`). Varyans ≈ ortalama × `DISPERSION` (yaklaşık katsayılar, geçmiş haftalarla kalibre edilmedi); oranlarda kalan
  şutların binom varyansı. Kategori ihtimali normal dağılımdan (sayaçlarda yarım puan berabere payı), hafta ihtimali kategoriler bağımsız sayılarak.
  Eşleşmeler ve Karşılaştır'da "Şu an / Tahmini sonuç" anahtarı (`fp.forecast`). Karşılaştır'da rakip seçilmemişse haftanın gerçek rakibi.
- **Serbest oyuncu önerisi (`lib/pickups.ts`, `#serbest-oyuncu`):** her serbest oyuncu × bırakılabilecek oyuncu için haftalık tahmin yeniden hesaplanır;
  puan = Σ öncelik ağırlığı × kategori kazanma ihtimalindeki değişim. Değişiklik yarından itibaren geçerli. Bu hafta gerçek rakibe, gelecek hafta
  ligin ortalama takımına karşı. Kalan sezon değerinde 1.5 Z'den fazla kaybettiren (`MAX_LONG_TERM_LOSS`) ve dokunulmazı bırakan öneri çıkmaz;
  kadroda yer varsa (`rosterCapacity`) kimse bırakılmaz. Takım, öncelik ve dokunulmaz ayarları Takas Önerileri ile ortak.
- **Paylaşım kartı (`lib/shareCard.ts`, `components/ShareButton`):** takas ya da biten oylama tarayıcıda canvas'a çizilir (1080 px PNG) ve panoya
  kopyalanır (`copyCard`; sadece https / localhost'ta). Takas kartında takımların aldığı oyuncular, hepsi adıyla (Σ ✗ olanlar "sayılmıyor"). Açık/iptal oylamada kart yok; kartta kimin ne oy verdiği yazmaz. Oyuncu fotoğrafı yok (başka kaynaktan görsel canvas'ı kilitler).
- **Takas önerileri (arayüzde, `lib/tradeSuggest.ts`, Web Worker'da `tradeSuggest.worker.ts`):** sunucuya yeni uç yok; oyuncu listesinden
  hesaplanır (yayın modunda da çalışır). **Z-skor kullanılmaz, ortalamalarla değerlendirilir:** takım kategori değeri = katılan oyuncuların
  (`countsForTeam`) seçili görünümdeki (maç başı (varsayılan) / son 15 gün / kalan sezon) toplamı, oranlar pay/paydadan (lig tablosuyla aynı).
  **Puan ortalamalardan (lig sırasından değil):** kategori puanı = (takas sonrası − önce) takım değeri / ligdeki takımların o kategorideki
  std'si × ağırlık (TOV'da azalış artı; `CatChange.score`); puan = toplamı. 1 puan = takımlar arası tipik fark kadar iyileşme. Eşitlikte
  ağırlıklı lig sırası yükselişi (diğer takımlar takas öncesi, karşı takım takas sonrası değerleriyle); lig sırası kartta bilgi olarak. Ağırlık = kategori önceliği, 3 seviye (`Priority`,
  `PRIORITY_WEIGHT`): Öncelikli 2, Normal 1, Punt 0 (küsurat yok). Seçili takımda kullanıcı seçer (düğmeler, `resolvePriorities`/`priorityWeights`);
  seçilmeyen kategori otomatik: otomatik punt = son 2 sırada ve bir üstteki takımdan, takım değerlerinin std'sinin 1 katından fazla geride
  (en fazla 2) → Punt, diğerleri Normal. Rakibin öncelikleri hep otomatik (punt'ları 0, diğerleri 1). Kartta kategori başına puan (`score`).
  Adaylar: her taraf 1–3 oyuncu (`MAX_SIDE`, tipler `TRADE_SIZES` 1-1 … 3-3; 2'liler takımın en değerli 8, 3'lüler en değerli 6 oyuncusundan;
  dokunulmazlar verilmez). Kapasite (`rosterCapacity`, `lib/stats.ts`) = aktif yer (`opts.rosterSize` = `state.rosterLimit`) + IL'e konabilecek
  oyuncular (en fazla IL yeri; `ilEligible`: ESPN durumu ↔ ligin IL durumları); lig ayarı yoksa toplama katılmayanlar IL sayılır. Takas sonrası
  kapasite aşılırsa sadece takasın getirdiği fazlalık kadar en zayıf 6 oyuncudan bırakılır; boş yeri olan takım bırakmadan alır.
  Kadrosu azalan, takas öncesi sayıya (kapasiteyi aşmadan) kadar en iyi 8 serbest oyuncudan ekler (`rosterBalance`; Takas Analizi uyarısı da aynı hesap)
  (2 eklenecekse en iyi 5'in ikilileri; en yüksek kazançlı ve pozisyonu geçen; `Suggestion.myDrops/myAdds/oppDrops/oppAdds`).
  Tip filtresi `opts.sizes` (arayüzde tek tip ya da "Hepsi"); "Hepsi"de `pickDiverse(…, mix)` listeyi tiplere sırayla paylaştırır
  (her tip sıradaki en iyisini verir, sonra dengeli kazanca göre sıralanır), yoksa serbest oyuncu eklemesi sayesinde 2-1'ler listeyi kaplar. Pozisyon: oyuncular ligin
  başlangıç yerlerine (`opts.rosterSlots`; yoksa standart 10 yer) eşleştirilir (`filledSlots`); takas doldurulabilen yer sayısını düşüremez.
  Pozisyon tercihi (`opts.getPos` / `givePos`): alınanlardan / verilenlerden en az biri seçilen pozisyonlardan birini oynayabilmeli; o pozisyonun en
  değerli 3'ü (`POS_POOL`) ikili/üçlü havuzlarına öncelikle girer.
  **Şart:** benim puanım > 0.1 (`MIN_GAIN`) ve **değer dengesi (oyuncu değeriyle):** oyuncu takas değeri `tradeValue` = ligin kategorilerinde
  Z toplamı (son 15 günde form Z'si; kalan sezonda × GP_ROS / kalan maç); paket değeri `packageValueOf` = Σ max(0, değer − serbest oyuncu
  seviyesi)^1.5 (`STAR_POWER`; seviye `replacementLevel` = 5. en iyi serbest oyuncunun değeri; yıldız ağırlığı: 10 → 31.6, iki 5 → 22.4).
  Rakibin değer farkı `valueDelta` = aldığı − verdiği paket değeri (eklediği serbest oyuncu / bıraktığı sayılmaz) ≥ −`valueMargin`
  (varsayılan 0.5, kaydırıcı 0–3; `fp.suggestValueTol`); ayrıca rakibin kategori puanı ≥ −(1 + `valueMargin`) (`OPP_CAT_GUARD`).
  Rakibin kategori puanında kazanması şart değil (aynı önceliklerle ortalama değişimi sıfır toplamlı). Önceki ölçüler kaldırıldı:
  0–100 yüzdelik değer (kategorilerde yüzdelik ortalaması SGA'yı Christian Braun'la aynı gösteriyordu) ve sadece rakibin kategori
  puanına bakan denge (SGA + Paul George ↔ Braun + Siakam'ı %66 "kabul" gösteriyordu).
  Sıra: benim puanım, sonra rakibin değer farkı. Kabul ihtimali = `σ(0.9·valueDelta + 0.3·rakip puanı + 0.2)`, %5–95
  (değer eşit → ~%55, −1 → ~%34, −2 → ~%17, +1 → ~%75).
  Aynı oyunculardan daha küçük bir takas en az aynı kazancı veriyorsa büyüğü elenir; bir oyuncu en fazla 3 öneride. Kapasitede sınırın sayısı (aktif yer) ve lig ayarındaki IL yerleri kullanılır. "Kadro sınırı uygula" açıksa lig sırası ve takımlar arası fark
  (std) lig tablosu / Takas Analizi gibi sınırla kırpılmış takım değerlerinden (`teamTotals`, `opts.punts`); takastaki takımın kendi değişimi kırpılmamış değerlerden.
  Uzun süre sakatlar (`outForTrades`: `GP_MISSED_INJ` > `LONG_INJURY_GAMES`, ör. sezonu kapatan) takasa hiç katılmaz: verilmez, alınmaz,
  bırakılmaz, serbest oyuncu olarak eklenmez (toplama katılmadıkları için "bedava" dolgu/bırakılacak oyuncu gibi görünüyorlardı);
  elle Σ ✓ yapılan istisna. Dışarıda kalan kadro oyuncuları `SuggestResult.injuredOut` (arayüzde gösterilmez).
  Kapatılan öneriler (kartta ✕): `opts.hidden` (`tradeKey` listesi) listeye girmez, yerine sıradaki gelir; `SuggestResult.hiddenCount`.
  Takaslamak istediğim oyuncular (🎯): `opts.mustGive` seçiliyse her öneride en az biri verilir; ikili/üçlü havuzlarına öncelikle girer
  (değeri düşük olsa da), bırakılacaklar arasına girmez, oyuncu başına 3 öneri sınırına takılmaz (`pickDiverse` `uncapped`).
  Dokunulmazla çakışırsa dokunulmaz geçerli; arayüzde bir oyuncu ikisinden yalnız birinde olabilir. Geçerli olanlar `SuggestResult.mustGive`.
  Kartta takastaki oyuncuların seçili görünümdeki kategori değerleri (`tradeAverages`: giden = verilen + bırakılan, gelen = alınan + eklenen
  serbest oyuncu; paket toplamları oranlarda birleşik isabet/denemeden; fark benim açımdan, TOV'da azalış iyi): masaüstünde tablo, telefonda
  oyuncu başına ısı şeridi (sadece fark renkli). Kartlar ≥1400 px'te iki sütun (`col-xxl-6`), altında tek sütun.
- **Kadro kaynağı sırası:** Yahoo API → Yahoo sayfaları (çerez) → `league_rosters.json` (sadece varsayılan lig) → veritabanındaki son kayıt.
  API hata verirse 10 dk devre dışı kalır.
- **İsim eşleştirme (Yahoo ↔ NBA):** `norm()` (aksan, nokta, Jr./III temizliği) ve `short_key()` (baş harf kısaltması).
  Eşleşmeyenler `/api/teams` yanıtında `unmatched` olarak döner.
- **Eşleşme kaynağı sırası:** Yahoo API → redzone (sadece içinde bulunulan hafta) → eşleşme sayfası HTML'i (geçmiş haftalar / yedek).
  Maç sürerken Yahoo eşleşme sayfası tabloyu HTML'de göndermez (`matchup_live`, boş `#redzone`); bu yüzden redzone kullanılır.
  Redzone JSON'unda oyuncuların (aktif, yedek `BN`/`IL`, bırakılan `--`) bu haftaki istatistikleri `lastUpdatedDate`'e kadardır;
  takım toplamı = hepsinin toplamı + bugün aktif slottakilerin maç akışından çıkan istatistikleri. Oranlar isabet/denemeden.
  Akış satırları: `S` şut (…|atan|asist|blok|tip|yer|değer 1/2/3|isabet), `R` ribaund (oyuncu 0 = takım), `E` top çalma
  (kaybeden, çalan), `F` faul (`F`) / top kaybı (`T`) / takım ihlali (`V`). Maç günü = akış zaman damgası (Pasifik) − 3 saat.
  Tanınmayan satırlar sayılmaz, konsola yazdırılır.
- **Önbellekler (bellekte):** istatistik 10 dk, sakatlık 30 dk, kadro 5 dk, eşleşme 2 dk, lig listesi 10 dk.
- **Kayıt (snapshot):** Kadro sadece Yahoo'dan okunduysa yazılır (yedek kaynak eski olabilir). Günde bir satır; aynı gün tekrar çalışırsa güncellenir (upsert). Bölümler ayrı işlemdir, biri hata verirse diğerleri kaydedilir.
  Takım kimliği `(league_id, yahoo_team_id)`; isim değişse de geçmiş korunur. Eşleşmeler hafta boyunca güncellenir.
- **Takas oylaması (`services/votes.py`):** Kişisel link anahtarının sadece SHA-256 özeti saklanır. Oylamayı yönetici (`ADMIN_KEY`) açar;
  seçmenler açılışta sabitlenir (ligdeki takımlar, takasın iki tarafı hariç). Takım kimliği Yahoo takım numarası (`team_id` ya da
  `team_key`'in `.t.N` kısmı). Cihaz kilidi: link ilk açıldığı cihaza (`X-Device-Id` özeti, `league_managers.device_hash`) bağlanır, başka
  cihazda 403; bir cihaz ligde tek takıma bağlı olabilir (`(league_id, device_hash)` benzersiz); yeni link ve "Cihazı sıfırla" bağı kaldırır.
  Oyun geldiği adresin HMAC özeti (`poll_votes.ip_hash`, anahtar `ADMIN_KEY`) saklanır; aynı ağdan birden fazla takım oy verdiyse sonuçta
  `same_network` işaretlenir, engellenmez (mobil operatör / aynı ev). Her takım bir kez oy verir (`poll_votes` birincil anahtar `(poll_id, team_key)`). Açıkken kimseye
  (yöneticiye de) onay/veto sayıları ve kimin ne oy verdiği gösterilmez, sadece kullanılan oy sayısı ve kişinin kendi oyu.
  Yönetici yanıtında (`admin=True`: `/admin/polls`, yönetici anahtarıyla `/polls/{id}`) ayrıca `turnout`: her seçmen için
  oy kullandı mı + ne zaman (oyun içeriği yok); seçmenlere gitmez. Arayüzde `AdminView` → `Turnout`, `lib/vote.ts turnoutSplit`.
  Yönetici istediği an "Şu an geçer mi?" (`check_poll`, `GET /admin/polls/{id}/check`): o ana kadarki oylarla, oylamanın kendi
  kuralıyla geçer/geçmez (ligin şu anki kuralı farklıysa ona göre de); onay/veto sayısı ve kimin ne oy verdiği dönmez, oylamayı
  bitirmez, kendiliğinden yenilenmez (`AdminView` → `CheckNow`, `lib/vote.ts checkText`).
  Bitiş: herkes oy verince ya da süre dolunca (yönetici açarken `duration_hours`, 1-168 saat, varsayılan 24; `OpenPollButton`) (istek geldiğinde kontrol edilir, zamanlayıcı yok). Geçme kuralı kademeli: bitişte
  kullanılan oy sayısı ≥ `min_votes` olan ilk kademenin onayı gerekir (varsayılan `config.VOTE_DEFAULT_RULE`: 9+ → 4, 6+ → 3, 0+ → 2);
  lig başına yönetimden değişir (`vote_settings`), açılışta `trade_polls.approval_rule`'a sabitlenir (kural yoksa eski sabit
  `required_approvals`). Bitince `required_approvals` kesin değerle yazılır; açıkken yanıtta şu anki oy sayısıyla gereken onay.
  Arayüz hesapları `lib/vote.ts` (`requiredFor`, `ruleText`, `ruleError`), düzenleyici `AdminView` → `RuleEditor`.
  Anlık görüntü (oyuncu istatistikleri, son maçlar, sakatlıklar, lig sırası) oylama açılırken arayüzde (`lib/vote.ts buildSnapshot`) üretilir.
- **Sezon:** Ekim ve sonrası yeni sezon sayılır (ör. Kasım 2026 → "2026-27"). Normal sezon bitişi ~12 Nisan.

## Kurallar
- Kod içi yorumlar ve kullanıcıya görünen metinler Türkçe; değişken/fonksiyon adları İngilizce.
- Gizli/yerel dosyalar asla commit'lenmez ve sunulmaz: `.env`, `yahoo_config.json`, `yahoo_token.json`,
  `yahoo_cookies.json`, `league_id.txt`, `league_rosters.json`, `chrome_profile/`, `debug_matchup.html`.
- Sunucu sadece `127.0.0.1`'e bağlanır; host'u `0.0.0.0` yapma. Tek istisna `Dockerfile` (Render konteyneri, yayın modu).
- Yayın modu (`PUBLIC_LEAGUE_ID`): şifre yok, sadece GET (istisnalar `POST /api/v1/league-requests`, `POST /api/v1/leagues/{id}/refresh` ve takas oylaması POST'ları,
  `security.PUBLIC_POST_RE`), adres başına istek sınırı, `/api/docs` kapalı, yayında olmayan lig 404. Yahoo/NBA/ESPN'e bağlanan hiçbir
  kod yayın modunda çalışmamalı; yazma sadece `league_requests` (lig isteği), `league_refreshes` (güncelleme isteği) ve oylama tablolarına (`league_managers`, `trade_polls`,
  `poll_votes`; sadece `VOTE_LEAGUE_ID` liglerinde, kişisel link ya da `ADMIN_KEY` ile). Buluta Yahoo dosyaları/çerezleri asla gitmez.
  Yeni bir canlı veri ucu eklenirse yayın modu karşılığı (`public.py` + yayıncıda gönderilen kayıt) da eklenir.
- CSP: arayüz sadece `'self'` script'i çalıştırır; CDN ekleme, paketi npm ile kur. `/api/docs` için ayrı, gevşek CSP var (`DOCS_CSP`).
- Arayüz hesapları (`lib/`) saf fonksiyon olarak yazılır ve test edilir; bileşenler sadece gösterir.
- `frontend/dist` ve `node_modules` commit'lenmez.
- Dış kaynak (Yahoo, ESPN, nba_api) hata verirse panel çökmemeli: boş veri / hata alanı döndür.
  Hatayı yutan `except` en azından hatayı yazdırmalı (`print`); sessiz yutma hata ayıklamayı zorlaştırır.
- `/api/` yanıtları `no-store`; yeni uçlar `/api/v1` altına, yanıt modeli `app/schemas.py`'ye eklenir.
- Şema yalnızca Alembic migration'larıyla değişir; `create_all` sadece testlerde.
- Veritabanı opsiyoneldir: `DATABASE_URL` yoksa veya DB kapalıysa canlı uçlar çalışmaya devam etmeli.
- PostgreSQL portu sadece `127.0.0.1`'e açılır; host portu 15432 (`POSTGRES_PORT`), çünkü 5432/5433 yerel PostgreSQL kurulumlarıyla çakışıyordu.
- Hesaplama mantığı `services/`'te kalır; router'lar sadece parametre alıp servis çağırır.
- `app/` içinde yol için `Path("...")` kullanma; `app/config.py`'deki sabitleri kullan.
- Davranış değişikliğinde `tests/` güncellenir, `python -m pytest` geçmeli.
- Testler internete ve yereldeki gerçek dosyalara (`league_rosters.json`, `league_id.txt`, `yahoo_config.json` ...) bağlı olmamalı:
  yeni dış kaynak fonksiyonu `conftest.py`'de sahtesiyle, yeni yerel dosya yolu `tmp_path`'e yönlendirilir.
- main'e doğrudan push yok; değişiklikler branch + PR ile.
- Commit mesajlarına, PR açıklamalarına ve koda Claude/AI imzası ekleme (`Co-Authored-By: Claude`, "Generated with Claude Code" vb.). Commit yazarı: EmirhanAk6.

## Yol Haritası
1. ✅ Backend katmanları + `/api/v1` JSON GET uçları
2. ✅ PostgreSQL (SQLAlchemy + Alembic): günlük istatistik, lig/takım/kadro, eşleşme ve sakatlık geçmişi
3. ✅ React + Vite + TypeScript arayüzü (eski `index.html` ve `/api/*` eski uçları kaldırıldı)
4. ✅ Liglerin herkese açık yayını (Render + Supabase, veri bilgisayardan gönderilir, sitede lig menüsü)
5. ✅ Başlangıç sayfası + ziyaretçinin ID ile açtığı herkese açık ligler (istek kuyruğu, bilgisayar işler)
6. ✅ Takas oylaması (DÜZGÜN LİG): kişisel linkler, gizli oy, maç kayıtları ve sakatlık bilgisiyle

## Bilinen Eksikler / Notlar
- `requirements.txt` sürüm sabitlemiyor.
- `frontend/tsconfig.tsbuildinfo` derleme çıktısı ama repoda; `npm run typecheck` her seferinde değiştirir. Commit'e katma; ileride `.gitignore`'a alınmalı.
- Yahoo sayfa ayrıştırması (`app/sources/yahoo_web.py`) sınıf adlarına değil içeriğe dayanır, ama Yahoo arayüz değişikliklerinde yine bozulabilir.
- `yahoo_redzone` Yahoo'nun belgelenmemiş uçlarına dayanır; akıştaki top kaybı kodları birkaç maçtan çıkarıldı.
- Yapılacaklar ve fikirler: `IDEAS.md` (oluşturulduğunda).
