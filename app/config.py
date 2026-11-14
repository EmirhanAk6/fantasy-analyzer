"""Uygulama genelindeki sabitler ve dosya yolları.

Yerel/gizli dosyalar repo kök dizininde durur (hepsi .gitignore'da).
Yollar bu dosyaya göre hesaplanır; sunucu hangi klasörden başlatılırsa başlatılsın aynı dosyalar kullanılır.
"""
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
INDEX_FILE = ROOT_DIR / "index.html"

# ---------- Fantazi kategorileri ----------
CATS = ["PTS", "REB", "AST", "STL", "BLK", "FG3M", "FG_PCT", "FT_PCT", "TOV"]
COUNTING = ["PTS", "REB", "AST", "STL", "BLK", "FG3M", "TOV"]
BASE_COLS = [
    "PLAYER_NAME", "TEAM_ABBREVIATION", "GP", "MIN",
    "PTS", "REB", "AST", "STL", "BLK", "FG3M",
    "FGM", "FGA", "FG_PCT", "FTM", "FTA", "FT_PCT", "TOV",
]
# Toplam ve kalan sezon tahmini hesaplanan sayaç istatistikleri
TOTAL_COLS = ["MIN", "PTS", "REB", "AST", "STL", "BLK", "FG3M", "FGM", "FGA", "FTM", "FTA", "TOV"]

MIN_MINUTES = 15          # Z-skor havuzu ve oyuncu listesi için dakika sınırı
SEASON_GAMES = 82

# ---------- Form (son 15 gün) ----------
FORM_DAYS = 15
FORM_WEIGHT = 0.4         # tahminde son 15 günün en fazla ağırlığı
FORM_FULL_GAMES = 5       # bu kadar maçtan sonra form tam ağırlık alır

# ---------- Sakatlık ----------
ESPN_INJURIES_URL = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/injuries"
SEASON_END_MONTH_DAY = (4, 12)   # normal sezonun yaklaşık bitişi (12 Nisan)
DEFAULT_OUT_DAYS = 10            # "Out" ama dönüş tarihi yok -> varsayılan
DEFAULT_DTD_GAMES = 1            # "Day-To-Day" ve dönüş tarihi yok -> 1 maç

# ---------- Önbellek süreleri (saniye) ----------
STATS_CACHE_SECONDS = 600
INJURY_CACHE_SECONDS = 1800
INJURY_RETRY_SECONDS = 120       # ESPN hata verirse tekrar deneme aralığı
ROSTERS_CACHE_SECONDS = 300      # kadro + puan durumu
MATCHUP_CACHE_SECONDS = 120      # canlı haftalık skor
LEAGUES_CACHE_SECONDS = 600
YAHOO_API_RETRY_SECONDS = 600    # Yahoo API hata verirse bu süre denenmez
