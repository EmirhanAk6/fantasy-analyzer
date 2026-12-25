"""Uygulama genelindeki sabitler ve dosya yolları.

Yerel/gizli dosyalar repo kök dizininde durur (hepsi .gitignore'da).
Yollar bu dosyaya göre hesaplanır; sunucu hangi klasörden başlatılırsa başlatılsın aynı dosyalar kullanılır.
"""
import os
from functools import cache
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent

# ---------- Yerel dosyalar ----------
ENV_FILE = ROOT_DIR / ".env"
YAHOO_CONFIG_FILE = ROOT_DIR / "yahoo_config.json"
YAHOO_TOKEN_FILE = ROOT_DIR / "yahoo_token.json"
YAHOO_COOKIE_FILE = ROOT_DIR / "yahoo_cookies.json"
LEAGUE_ID_FILE = ROOT_DIR / "league_id.txt"
LEAGUE_ROSTERS_FILE = ROOT_DIR / "league_rosters.json"
DEBUG_MATCHUP_FILE = ROOT_DIR / "debug_matchup.html"
CHROME_PROFILE_DIR = ROOT_DIR / "chrome_profile"
FRONTEND_DIST = ROOT_DIR / "frontend" / "dist"   # React derleme çıktısı (npm run build)

# ---------- Fantazi kategorileri ----------
# Varsayılan lig (Yahoo standart 9 kategori). Lig başka kategorilerle oynanıyorsa (ör. 3PT%, DD)
# kategoriler ligin eşleşme sayfasından okunur: app/services/categories.py
CATS = ["PTS", "REB", "AST", "STL", "BLK", "FG3M", "FG_PCT", "FT_PCT", "TOV"]
COUNTING = ["PTS", "REB", "AST", "STL", "BLK", "FG3M", "TOV"]
# Desteklenen diğer kategoriler
EXTRA_COUNTING = ["DD2", "TD3", "OREB", "DREB", "FGM", "FTM"]   # double-double, triple-double, hücum/savunma ribaundu
COUNTING_ALL = COUNTING + EXTRA_COUNTING
# Oran kategorileri: (pay, payda). Z-skoru hacim ağırlıklı "impact" ile (pay − payda × lig oranı)
RATIO_CATS = {"FG_PCT": ("FGM", "FGA"), "FT_PCT": ("FTM", "FTA"), "FG3_PCT": ("FG3M", "FG3A"), "ATO": ("AST", "TOV")}
ALL_CATS = COUNTING_ALL + list(RATIO_CATS)
LOWER_IS_BETTER = {"TOV"}
# Yahoo kategori adı -> iç ad (sadece puanlanan kategoriler; FGM/A gibi gösterim sütunları yok)
YAHOO_CATS = {
    "PTS": "PTS", "REB": "REB", "AST": "AST", "ST": "STL", "STL": "STL", "BLK": "BLK",
    "3PTM": "FG3M", "3PM": "FG3M", "TO": "TOV", "TOV": "TOV",
    "FG%": "FG_PCT", "FT%": "FT_PCT", "3PT%": "FG3_PCT", "A/T": "ATO",
    "DD": "DD2", "TD": "TD3", "OREB": "OREB", "DREB": "DREB", "FGM": "FGM", "FTM": "FTM",
}
BASE_COLS = [
    "PLAYER_NAME", "TEAM_ABBREVIATION", "GP", "MIN",
    "PTS", "REB", "OREB", "DREB", "AST", "STL", "BLK", "FG3M", "FG3A", "FG3_PCT",
    "FGM", "FGA", "FG_PCT", "FTM", "FTA", "FT_PCT", "TOV", "DD2", "TD3",
]
# Toplam ve kalan sezon tahmini hesaplanan sayaç istatistikleri
TOTAL_COLS = ["MIN", "PTS", "REB", "OREB", "DREB", "AST", "STL", "BLK", "FG3M", "FG3A",
              "FGM", "FGA", "FTM", "FTA", "TOV", "DD2", "TD3"]

MIN_MINUTES = 15          # Z-skor havuzu ve oyuncu listesi için dakika sınırı
SEASON_GAMES = 82

# ---------- Form (son 15 gün) ----------
FORM_DAYS = 15
FORM_WEIGHT = 0.4         # tahminde son 15 günün en fazla ağırlığı
FORM_FULL_GAMES = 5       # bu kadar maçtan sonra form tam ağırlık alır

# ---------- Beklenen ortalama (bu sezon az maçlı oyuncular) ----------
# Bu sezon EXPECTED_MIN_GAMES'ten az maçı olan oyuncunun ortalaması geçen sezonla harmanlanır:
# bu sezonun payı = (GP / EXPECTED_MIN_GAMES)² (1 maç %4 ... 4 maç %64, 5+ maç %100)
EXPECTED_MIN_GAMES = 5
PREV_SEASON_CACHE_SECONDS = 12 * 3600  # geçen sezon verisi sezon içinde değişmez
# ---------- Oynama oranı (kalan sezon maç tahmini, services/availability.py) ----------
AVAIL_SERIOUS_STREAK = 15        # bu kadar ve fazla art arda kaçırılan maç = ciddi sakatlık, yok sayılır
AVAIL_END_GAMES = 15             # sezonun son maçları (dinlendirme/tanking) ayrı oran
AVAIL_PRIOR_GAMES = 20           # az gözlemli oran lig ortalamasına bu kadar maçlık ağırlıkla çekilir
AVAIL_CURRENT_K = 20             # bu sezonun payı ≈ gözlenen maç / (gözlenen maç + 20)
AVAIL_HISTORY_CACHE_SECONDS = 24 * 3600  # geçmiş sezon maç kayıtları ve bu sezonun takvimi

# Ortalaması harmanlanan oyuncularda bu sezonun ham değerleri <SÜTUN>_RAW olarak saklanır
RAW_COLS = TOTAL_COLS + list(RATIO_CATS)

# ---------- Sakatlık ----------
ESPN_INJURIES_URL = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/injuries"
SEASON_END_MONTH_DAY = (4, 12)   # normal sezonun yaklaşık bitişi (12 Nisan)
DEFAULT_OUT_DAYS = 10            # "Out" ama dönüş tarihi yok -> varsayılan
DEFAULT_DTD_GAMES = 1            # "Day-To-Day" ve dönüş tarihi yok -> 1 maç
LONG_INJURY_GAMES = 3            # Bundan fazla maç kaçıracak oyuncu takımın ortalama/Z toplamına katılmaz

# ---------- Önbellek süreleri (saniye) ----------
STATS_CACHE_SECONDS = 600
INJURY_CACHE_SECONDS = 1800
INJURY_RETRY_SECONDS = 120       # ESPN hata verirse tekrar deneme aralığı
ROSTERS_CACHE_SECONDS = 300      # kadro + puan durumu
MATCHUP_CACHE_SECONDS = 120      # canlı haftalık skor
LEAGUES_CACHE_SECONDS = 600
CATEGORIES_CACHE_SECONDS = 6 * 3600  # ligin kategorileri (eşleşme sayfasından)
ROSTER_SLOTS_CACHE_SECONDS = 6 * 3600  # ligin kadro yerleri (ayarlar sayfasından)
YAHOO_API_RETRY_SECONDS = 600    # Yahoo API hata verirse bu süre denenmez

# ---------- Veritabanı (PostgreSQL) ----------
SNAPSHOT_INTERVAL_SECONDS = 6 * 3600   # arka planda kayıt aralığı (aynı günün kaydı güncellenir)
SNAPSHOT_START_DELAY_SECONDS = 60      # sunucu açıldıktan sonra ilk kayıt

# ---------- Yayın (Render + Supabase) ----------
# Bilgisayardaki panel (yayıncı) PUBLISH_LEAGUE_ID'deki ligleri (virgülle ayrılmış) PUBLISH_DATABASE_URL'e yazar.
# Buluttaki site (yayın modu) PUBLIC_LEAGUE_ID ayarlıysa veriyi sadece DATABASE_URL'den okur, şifre sormaz;
# yayındaki tüm ligler menüde görünür, PUBLIC_LEAGUE_ID ilk açılışta seçili olan ligdir.
PUBLISH_SHARED_ID = "_ortak"           # liglerden bağımsız yayın verisinin (oyuncu tablosu, geçmiş) league_id'si
PUBLISH_INTERVAL_SECONDS = 15 * 60     # yayına gönderme aralığı (sadece değişen veri gönderilir)
PUBLISH_START_DELAY_SECONDS = 30
PUBLISH_HISTORY_EVERY_SECONDS = 6 * 3600  # oyuncu geçmişi bu aralıkla gönderilir
PUBLISH_HISTORY_DAYS = 60              # yayındaki oyuncu geçmişi (arayüz 60 gün gösterir)
PUBLISH_INJURY_DAYS = 180
PUBLIC_CHECK_SECONDS = 60              # yayın modunda verinin değişip değişmediğine bakma aralığı
PUBLIC_RATE_LIMIT = 240                # yayın modunda bir adresten dakikada en fazla istek

# ---------- Ziyaretçinin ID ile açtığı ligler (yayın modu) ----------
# Site isteği league_requests tablosuna yazar; bilgisayardaki yayıncı REQUEST_POLL_SECONDS'ta bir bakar,
# lig herkese açıksa yayına gönderir. Son REQUEST_ACTIVE_DAYS günde açılan ligler 15 dk'da bir güncellenir.
REQUEST_POLL_SECONDS = 20
REQUEST_BATCH = 3                      # bir turda en fazla işlenecek istek
REQUEST_ACTIVE_DAYS = 7
REQUEST_RETRY_SECONDS = 3600           # açılamayan (özel) lig bu süre sonra tekrar istenebilir
REQUEST_SEEN_EVERY_SECONDS = 3600      # açılış zamanı en fazla bu sıklıkla yazılır
REQUEST_PER_IP_HOUR = 10               # bir adresten saatte en fazla yeni istek
REQUEST_MAX_PENDING = 30               # kuyrukta en fazla bekleyen istek
LEAGUE_MISSING_LIMIT = 2               # lig Yahoo'da art arda bu kadar gönderimde bulunamazsa (404) işlem yapılır
LEAGUE_MISSING_SKIP_SECONDS = 86400    # bulunamayan PUBLISH_LEAGUE_ID ligi bu süre denenmez (ziyaretçi ligi yayından kalkar)
REQUEST_MAX_TOTAL = 300                # toplam istek sınırı (Supabase ücretsiz plan alanı için)

# ---------- "Güncelle" düğmesi (yayın modu) ----------
# Site isteği league_refreshes tablosuna yazar; yayıncı ligin kadro ve eşleşmelerini Yahoo'dan yeniden okur.
REFRESH_COOLDOWN_SECONDS = 120         # lig başına iki güncelleme arası en az süre (Yahoo'yu yormamak için)
REFRESH_PER_IP_HOUR = 30               # bir adresten saatte en fazla güncelleme isteği
REFRESH_MAX_PENDING = 30               # kuyrukta en fazla bekleyen güncelleme
HEARTBEAT_SECONDS = 60                 # yayıncının "açığım" bilgisini yazma aralığı
PUBLISHER_OFFLINE_SECONDS = 180        # bu süredir haber yoksa yayıncı kapalı sayılır

# ---------- Maç kayıtları ----------
GAME_LOG_CACHE_SECONDS = STATS_CACHE_SECONDS  # bu sezonun maç kayıtları (oynama oranı da kullanır)
GAME_LOG_LIMIT = 10                    # oyuncu başına yayına giden / gösterilen en fazla maç
GAME_LOG_SEASON_LIMIT = 100            # oyuncu penceresinde tüm sezon (oynadığı maç; ayrı, sıkıştırılmış yayın kaydı)

# ---------- Takas oylaması (sadece VOTE_LEAGUE_ID'deki liglerde) ----------
# VOTE_LEAGUE_ID: virgülle ayrılmış lig ID'leri (ör. 37808). Hem bilgisayardaki .env'de (maç kayıtları yayına gitsin)
# hem Render'da (oylama açılsın) ayarlanır. ADMIN_KEY: sadece Render'da; oylama açma ve link yönetimi için.
# Geçme kuralı (kademeli): 24 saat dolunca ya da herkes oy verince KULLANILAN oy sayısına göre gereken onay.
# Kullanılan oy ≥ min_votes olan ilk kademe geçerli (büyükten küçüğe). Yönetim sayfasından lig başına değiştirilebilir
# (vote_settings tablosu); oylama açılırken o anki kural oylamaya sabitlenir.
VOTE_DEFAULT_RULE = [
    {"min_votes": 9, "approvals": 4},   # 9-10 oy → en az 4 onay
    {"min_votes": 6, "approvals": 3},   # 6-8 oy → en az 3 onay
    {"min_votes": 0, "approvals": 2},   # 5 ve altı → en az 2 onay
]
VOTE_RULE_MAX_TIERS = 6
VOTE_RULE_MAX_VALUE = 30
VOTE_DURATION_SECONDS = 24 * 3600      # varsayılan oylama süresi (yönetici açarken değiştirebilir)
VOTE_DURATION_MIN_HOURS = 1
VOTE_DURATION_MAX_HOURS = 168          # en fazla 7 gün
VOTE_REASON_MAX = 280                  # gerekçe uzunluğu
VOTE_TOKEN_BYTES = 24                  # kişisel link anahtarı (base64url ~32 karakter)
VOTE_MAX_OPEN_POLLS = 20               # aynı anda en fazla açık oylama
VOTE_SNAPSHOT_MAX_BYTES = 200_000      # oylama açılırken gönderilen anlık görüntü sınırı
NOTIFY_CLOSING_HOURS = 3               # Telegram: oylama bitmeden kaç saat önce hatırlatılsın
NOTIFY_CODE_MINUTES = 30               # Telegram bağlama kodunun geçerlilik süresi
VOTE_ADMIN_FAIL_LIMIT = 10             # bir adresten saatte en fazla hatalı yönetici anahtarı


def get_env(key, default=None):
    """Önce ortam değişkeni, sonra .env dosyası."""
    if os.environ.get(key):
        return os.environ[key]
    try:
        for line in ENV_FILE.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                k, v = line.split("=", 1)
                if k.strip() == key:
                    return v.strip().strip('"').strip("'") or default
    except FileNotFoundError:
        pass
    return default


def _id_list(value):
    out = []
    for x in (value or "").split(","):
        x = x.strip()
        if x.isdigit() and x not in out:
            out.append(x)
    return out


@cache
def vote_league_ids():
    """Takas oylamasının açık olduğu ligler (VOTE_LEAGUE_ID, virgülle ayrılmış)."""
    return tuple(_id_list(get_env("VOTE_LEAGUE_ID")))


@cache
def site_url():
    """Yayındaki sitenin adresi (Telegram mesajlarındaki bağlantı). SITE_URL ile değiştirilir."""
    return (get_env("SITE_URL") or "https://fantasy-analyzer-z6hs.onrender.com").strip().rstrip("/")


def admin_key():
    """Oylama yöneticisi anahtarı (ADMIN_KEY). Boşsa yönetici uçları kapalıdır."""
    return (get_env("ADMIN_KEY") or "").strip()


@cache  # her istekte .env okunmasın; değişiklik sunucu yeniden başlatılınca geçerli olur
def public_league_id():
    """Yayın modu: ayarlıysa site sadece bu ligi, sadece veritabanından gösterir ve şifre sormaz."""
    return (get_env("PUBLIC_LEAGUE_ID") or "").strip()
