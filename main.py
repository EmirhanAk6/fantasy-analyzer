import json
import re
import threading
import time
import unicodedata

import pandas as pd
import requests
from datetime import date, datetime, timedelta
from pathlib import Path

from fastapi import FastAPI
from fastapi.responses import FileResponse
from nba_api.stats.endpoints import leaguedashplayerstats, leaguedashteamstats

import security
import yahoo_web
from yahoo_league import YahooLeague

# API dokümantasyon sayfaları kapalı (/docs, /redoc, /openapi.json)
app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
# Her istek şifre kontrolünden geçer
app.middleware("http")(security.auth_middleware)

INDEX_FILE = Path(__file__).with_name("index.html")


@app.get("/", include_in_schema=False)
def index():
    """Panel sayfası. Sadece index.html sunulur; klasördeki diğer dosyalar (çerezler, .env) asla."""
    return FileResponse(INDEX_FILE, media_type="text/html")

CATS = ["PTS", "REB", "AST", "STL", "BLK", "FG3M", "FG_PCT", "FT_PCT", "TOV"]
COUNTING = ["PTS", "REB", "AST", "STL", "BLK", "FG3M", "TOV"]
BASE_COLS = [
    "PLAYER_NAME", "TEAM_ABBREVIATION", "GP", "MIN",
    "PTS", "REB", "AST", "STL", "BLK", "FG3M",
    "FGM", "FGA", "FG_PCT", "FTM", "FTA", "FT_PCT", "TOV",
]
MIN_MINUTES = 15
SEASON_GAMES = 82
# Toplam ve kalan sezon tahmini hesaplanan sayaç istatistikleri
FORM_DAYS = 15
FORM_WEIGHT = 0.4       # tahminde son 15 günün en fazla ağırlığı
FORM_FULL_GAMES = 5     # bu kadar maçtan sonra form tam ağırlık alır
TOTAL_COLS = ["MIN", "PTS", "REB", "AST", "STL", "BLK", "FG3M", "FGM", "FGA", "FTM", "FTA", "TOV"]
CACHE_SECONDS = 600

# --- Sakatlık ---
ESPN_INJURIES_URL = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/injuries"
INJURY_CACHE_SECONDS = 1800
SEASON_END_MONTH_DAY = (4, 12)   # normal sezonun yaklaşık bitişi (12 Nisan)
DEFAULT_OUT_DAYS = 10            # "Out" ama dönüş tarihi yok -> varsayılan
DEFAULT_DTD_GAMES = 1            # "Day-To-Day" ve dönüş tarihi yok -> 1 maç
SEASON_ENDING_RE = re.compile(r"(rest of the|remainder of the|for the) season|season-ending", re.I)
_injury_cache = {"time": 0, "data": {}, "error": None}
_cache = {"time": 0, "df": None}

LEAGUE_CACHE_SECONDS = 300   # kadro + puan durumu
MATCHUP_CACHE_SECONDS = 120  # canlı haftalık skor
_league = {"obj": None, "rosters": None, "r_time": 0, "matchups": None, "m_time": 0}
_league_lock = threading.Lock()


def get_current_nba_season():
    now = datetime.now()
    if now.month >= 10:
        return f"{now.year}-{str(now.year + 1)[2:]}"
    return f"{now.year - 1}-{str(now.year)[2:]}"


# ---------- İsim eşleştirme (Yahoo <-> NBA) ----------
def norm(name):
    """'Darius Acuff Jr.' -> 'darius acuff', 'Y. Konan Niederhäuser' -> 'y konan niederhauser'"""
    s = unicodedata.normalize("NFKD", str(name)).encode("ascii", "ignore").decode().lower()
    s = re.sub(r"[.'\-]", " ", s)
    tokens = [t for t in s.split() if t not in {"jr", "sr", "ii", "iii", "iv"}]
    return " ".join(tokens)


def short_key(n):
    """'yanic konan niederhauser' -> 'y konan niederhauser' (Yahoo kısaltmaları için)"""
    tokens = n.split()
    return f"{tokens[0][0]} {' '.join(tokens[1:])}" if len(tokens) > 1 else n


# ---------- Sakatlık raporu (ESPN) ----------
def fetch_injuries():
    """{norm(isim): {...}} döndürür. Hata olursa boş sözlük (panel yine çalışır)."""
    if time.time() - _injury_cache["time"] < INJURY_CACHE_SECONDS:
        return _injury_cache["data"]
    out = {}
    try:
        r = requests.get(ESPN_INJURIES_URL, timeout=15, headers={"User-Agent": "Mozilla/5.0"})
        r.raise_for_status()
        for team in r.json().get("injuries", []):
            for inj in team.get("injuries", []):
                name = (inj.get("athlete") or {}).get("displayName")
                if not name:
                    continue
                details = inj.get("details") or {}
                comment = f"{inj.get('shortComment') or ''} {inj.get('longComment') or ''}"
                status = inj.get("status") or ""
                if SEASON_ENDING_RE.search(comment) or "season" in status.lower():
                    status = "Out For Season"
                out[norm(name)] = {
                    "INJ_STATUS": status,
                    "INJ_TYPE": details.get("type") or "",
                    "INJ_RETURN": details.get("returnDate"),
                    "INJ_NOTE": (inj.get("shortComment") or "").strip(),
                    "INJ_DATE": (inj.get("date") or "")[:10],
                }
        _injury_cache.update(time=time.time(), data=out, error=None)
    except Exception as e:
        # Bir sonraki denemeyi 2 dk sonra yap, eski veriyi koru
        _injury_cache.update(time=time.time() - INJURY_CACHE_SECONDS + 120, error=str(e))
        return _injury_cache["data"]
    return out


def season_end_date():
    start_year = int(get_current_nba_season()[:4])
    return date(start_year + 1, *SEASON_END_MONTH_DAY)


def apply_injuries(df):
    """Sakatlık sütunlarını ekler ve kaçırılacak maçları tahmin eder."""
    injuries = fetch_injuries()
    keys = df["PLAYER_NAME"].map(norm)
    for col in ["INJ_STATUS", "INJ_TYPE", "INJ_RETURN", "INJ_NOTE", "INJ_DATE"]:
        df[col] = [injuries.get(k, {}).get(col) for k in keys]
    df["INJ_STATUS"] = df["INJ_STATUS"].fillna("")

    today = date.today()
    days_left = max((season_end_date() - today).days, 1)
    # Takımın günlük maç hızı: kalan maç / kalan gün (~0.45)
    games_per_day = df["GP_REMAINING"] / days_left

    missed = []
    for status, ret, rate, rem in zip(df["INJ_STATUS"], df["INJ_RETURN"], games_per_day, df["GP_REMAINING"]):
        if not status:
            missed.append(0.0)
            continue
        if status == "Out For Season":
            missed.append(float(rem))
            continue
        days = None
        if isinstance(ret, str) and ret:
            try:
                days = max((date.fromisoformat(ret[:10]) - today).days, 0)
            except ValueError:
                days = None
        if days is not None:
            m = days * rate
        elif status.lower().startswith("out"):
            m = DEFAULT_OUT_DAYS * rate
        else:
            m = DEFAULT_DTD_GAMES
        missed.append(float(min(m, rem)))
    df["GP_MISSED_INJ"] = pd.Series(missed, index=df.index).round(1)
    return df


# ---------- Yahoo lig verisi ----------
def get_league():
    with _league_lock:
        if _league["obj"] is None:
            _league["obj"] = YahooLeague()
        return _league["obj"]


def load_rosters_from_json(path="league_rosters.json"):
    """yahoo_bot.py (Selenium) çıktısını okur."""
    with open(path, encoding="utf-8") as f:
        data = json.load(f)
    return {
        team: info if isinstance(info, dict) else {"players": info, "rank": None, "record": None}
        for team, info in data.items()
    }


_api_state = {"disabled_until": 0, "error": None}
API_RETRY_SECONDS = 600


def api_league_for(league_id):
    """Yahoo API bu lig için kullanılabiliyorsa YahooLeague, yoksa None.
    API onaysız/ayarsızsa 10 dk boyunca tekrar denenmez (sayfa hızlı kalsın)."""
    if time.time() < _api_state["disabled_until"]:
        return None
    try:
        lg = get_league()
    except Exception as e:
        _api_state.update(disabled_until=time.time() + API_RETRY_SECONDS, error=str(e))
        return None
    return lg if lg.league_key.endswith(f".l.{league_id}") else None


def load_rosters_from_api(lg):
    standings = lg.standings()
    rosters = lg.rosters()
    for info in rosters.values():
        s = standings.get(info["team_key"], {})
        info.update(rank=s.get("rank"), record=s.get("record"), manager=s.get("manager"))
    return rosters


_rosters_cache = {}  # league_id -> (time, rosters, source)


def load_rosters(league_id=""):
    """Seçili ligin kadroları + puan durumu (5 dk önbellek).

    Sıra: Yahoo API (onaylıysa) -> Yahoo sayfaları (giriş çerezleriyle)
          -> league_rosters.json (bot çıktısı, sadece aynı lig için).
    """
    league_id = str(league_id or default_league_id()).strip()
    if not league_id:
        raise RuntimeError("Lig seçilmedi. Menüden bir lig seçin veya lig ID girin.")

    cached = _rosters_cache.get(league_id)
    if cached and time.time() - cached[0] < LEAGUE_CACHE_SECONDS:
        _league["source"] = cached[2]
        return cached[1]

    errors = []
    rosters = source = None
    lg = api_league_for(league_id)
    if lg:
        try:
            rosters, source = load_rosters_from_api(lg), "yahoo_api"
        except Exception as e:
            _api_state.update(disabled_until=time.time() + API_RETRY_SECONDS, error=str(e))
    if rosters is None:
        try:
            rosters, source = yahoo_web.league_rosters(league_id), "yahoo_web"
        except Exception as e:
            errors.append(str(e))
    if rosters is None and league_id == default_league_id():
        try:
            rosters, source = load_rosters_from_json(), "league_rosters.json"
        except FileNotFoundError:
            pass
    if rosters is None:
        raise RuntimeError(errors[0] if errors else "Lig verisi alınamadı.")

    _rosters_cache[league_id] = (time.time(), rosters, source)
    _league["source"] = source
    return rosters


# ---------- İstatistik + Z-skor ----------
def build_player_table():
    if _cache["df"] is not None and time.time() - _cache["time"] < CACHE_SECONDS:
        return _cache["df"].copy()

    season = get_current_nba_season()
    raw = leaguedashplayerstats.LeagueDashPlayerStats(
        season=season, per_mode_detailed="PerGame"
    ).get_data_frames()[0]
    totals = leaguedashplayerstats.LeagueDashPlayerStats(
        season=season, per_mode_detailed="Totals"
    ).get_data_frames()[0]
    team_stats = leaguedashteamstats.LeagueDashTeamStats(
        season=season, per_mode_detailed="Totals"
    ).get_data_frames()[0]

    # Son 15 gün (toplam) -> maç başı form ortalaması
    try:
        today = datetime.now()
        recent = leaguedashplayerstats.LeagueDashPlayerStats(
            season=season,
            per_mode_detailed="Totals",
            date_from_nullable=(today - timedelta(days=FORM_DAYS)).strftime("%m/%d/%Y"),
            date_to_nullable=today.strftime("%m/%d/%Y"),
        ).get_data_frames()[0]
    except Exception:
        recent = pd.DataFrame(columns=["PLAYER_ID", "GP"] + TOTAL_COLS)

    df = raw[["PLAYER_ID", "TEAM_ID"] + BASE_COLS].copy()
    df["POSITION"] = "-"

    # --- Şu ana kadarki toplamlar ---
    totals = totals[["PLAYER_ID"] + TOTAL_COLS].rename(columns={c: f"{c}_TOT" for c in TOTAL_COLS})
    df = df.merge(totals, on="PLAYER_ID", how="left")

    # --- Kalan sezon tahmini ---
    # Kalan maç = 82 - oyuncunun NBA takımının oynadığı maç
    # Beklenen maç = kalan maç x (oyuncu maçı / takım maçı)  -> sakatlık/rotasyon payı
    team_gp = dict(zip(team_stats["TEAM_ID"], team_stats["GP"]))
    df["TEAM_GP"] = df["TEAM_ID"].map(team_gp).fillna(df["GP"])
    remaining = (SEASON_GAMES - df["TEAM_GP"]).clip(lower=0)
    availability = (df["GP"] / df["TEAM_GP"].replace(0, float("nan"))).clip(upper=1).fillna(0)
    df["GP_REMAINING"] = remaining.astype(int)
    # Sakatlık: dönüş tarihine kadar kaçırılacak maçlar düşülür
    df = apply_injuries(df)
    df["GP_ROS"] = ((remaining - df["GP_MISSED_INJ"]).clip(lower=0) * availability).round(1)
    # Son 15 gün maç başı ortalamaları
    recent = recent[["PLAYER_ID", "GP"] + TOTAL_COLS].rename(
        columns={"GP": "GP_L15", **{c: f"{c}_L15T" for c in TOTAL_COLS}}
    )
    df = df.merge(recent, on="PLAYER_ID", how="left")
    df["GP_L15"] = df["GP_L15"].fillna(0).astype(int)
    gp15 = df["GP_L15"].replace(0, float("nan"))

    # Form ağırlığı: son 15 günde maç sayısı arttıkça 0 -> FORM_WEIGHT
    df["FORM_W"] = (FORM_WEIGHT * (df["GP_L15"] / FORM_FULL_GAMES).clip(upper=1)).round(2)

    for c in TOTAL_COLS:
        df[f"{c}_TOT"] = df[f"{c}_TOT"].fillna(0)
        season_pg = df[f"{c}_TOT"] / df["GP"].replace(0, float("nan"))
        form_pg = df[f"{c}_L15T"] / gp15
        df[f"{c}_L15"] = form_pg.fillna(0).round(1)
        blended = (1 - df["FORM_W"]) * season_pg + df["FORM_W"] * form_pg.fillna(season_pg)
        df[f"{c}_ROS"] = (blended * df["GP_ROS"]).fillna(0).round(1)
        df.drop(columns=f"{c}_L15T", inplace=True)

    for made, att, out in [("FGM", "FGA", "FG_PCT_L15"), ("FTM", "FTA", "FT_PCT_L15")]:
        df[out] = (df[f"{made}_L15"] / df[f"{att}_L15"].replace(0, float("nan"))).fillna(0).round(3)

    # Form trendi: son 15 gün değeri - sezon değeri (Z-skor ölçeğinde, aşağıda hesaplanır)

    # Ortalama/standart sapma sadece 15+ dakika oynayan havuzdan,
    # ama skorlar herkese uygulanır (kadrodaki yedekler de değer alsın diye)
    pool = df[df["MIN"] >= MIN_MINUTES]
    lg_fg = pool["FGM"].sum() / pool["FGA"].sum()
    lg_ft = pool["FTM"].sum() / pool["FTA"].sum()
    df["FG_IMPACT"] = df["FGM"] - df["FGA"] * lg_fg
    df["FT_IMPACT"] = df["FTM"] - df["FTA"] * lg_ft
    pool = df[df["MIN"] >= MIN_MINUTES]

    for cat in COUNTING:
        z = (df[cat] - pool[cat].mean()) / pool[cat].std()
        df[f"{cat}_Z"] = -z if cat == "TOV" else z
    for raw_cat, impact in [("FG_PCT", "FG_IMPACT"), ("FT_PCT", "FT_IMPACT")]:
        df[f"{raw_cat}_Z"] = (df[impact] - pool[impact].mean()) / pool[impact].std()

    z_cols = [f"{c}_Z" for c in CATS]
    df[z_cols] = df[z_cols].fillna(0)
    df["TOTAL_Z"] = df[z_cols].sum(axis=1)

    # Son 15 gün Z-skoru (aynı lig ortalamasına göre) ve form trendi
    for cat in COUNTING:
        z = (df[f"{cat}_L15"] - pool[cat].mean()) / pool[cat].std()
        df[f"{cat}_Z_L15"] = -z if cat == "TOV" else z
    for raw_cat, made, att, impact, lg in [
        ("FG_PCT", "FGM", "FGA", "FG_IMPACT", lg_fg),
        ("FT_PCT", "FTM", "FTA", "FT_IMPACT", lg_ft),
    ]:
        imp15 = df[f"{made}_L15"] - df[f"{att}_L15"] * lg
        df[f"{raw_cat}_Z_L15"] = (imp15 - pool[impact].mean()) / pool[impact].std()
    z15 = [f"{c}_Z_L15" for c in CATS]
    df[z15] = df[z15].fillna(0)
    has_form = df["GP_L15"] > 0
    df["TOTAL_Z_L15"] = df[z15].sum(axis=1).where(has_form, 0).round(2)
    df["FORM_TREND"] = (df["TOTAL_Z_L15"] - df["TOTAL_Z"]).where(has_form, 0).round(2)

    df["NORM"] = df["PLAYER_NAME"].map(norm)
    df["SHORT"] = df["NORM"].map(short_key)

    _cache.update(time=time.time(), df=df)
    return df.copy()


def attach_owners(df, rosters):
    owner = {norm(p): team for team, info in rosters.items() for p in info["players"]}
    df["FANTASY_TEAM"] = [
        owner.get(n) or owner.get(s) or "Free Agent" for n, s in zip(df["NORM"], df["SHORT"])
    ]
    known = set(df["NORM"]) | set(df["SHORT"])
    unmatched = [
        f"{p} ({team})"
        for team, info in rosters.items()
        for p in info["players"]
        if norm(p) not in known
    ]
    return df, unmatched


@app.get("/api/stats")
def get_stats(league_id: str = ""):
    try:
        rosters = load_rosters(league_id)
    except Exception:
        rosters = {}  # Yahoo'ya ulaşılamazsa oyuncu tablosu yine çalışsın
    df, _ = attach_owners(build_player_table(), rosters)
    # 15+ dakika oynayanlar + dakikası az olsa da bir fantazi takımda olanlar
    active = df[(df["MIN"] >= MIN_MINUTES) | (df["FANTASY_TEAM"] != "Free Agent")]
    active = active.sort_values("TOTAL_Z", ascending=False)
    active["TOTAL_Z"] = active["TOTAL_Z"].round(2)
    active = active.drop(columns=["NORM", "SHORT"])
    active = active.astype(object).where(pd.notna(active), None)
    return active.to_dict(orient="records")


@app.get("/api/teams")
def get_teams(exclude_injured: bool = False, league_id: str = ""):
    """exclude_injured=true -> şu an 'Out' olan oyuncular takım toplamına katılmaz."""
    try:
        rosters = load_rosters(league_id)
    except Exception as e:
        return {"teams": [], "unmatched": [], "error": str(e)}
    if not rosters:
        return {"teams": [], "unmatched": [], "error": "Ligde takım bulunamadı."}

    df, unmatched = attach_owners(build_player_table(), rosters)
    rows = []
    for team, info in rosters.items():
        t_all = df[df["FANTASY_TEAM"] == team]
        out_mask = t_all["INJ_STATUS"].str.lower().str.startswith("out")
        t = t_all[~out_mask] if exclude_injured else t_all
        row = {
            "TEAM": team,
            "RANK": info.get("rank"),
            "RECORD": info.get("record"),
            "MANAGER": info.get("manager"),
            "PLAYERS": int(len(t)),
            "INJURED": [
                {"name": r.PLAYER_NAME, "status": r.INJ_STATUS, "return": r.INJ_RETURN}
                for r in t_all[t_all["INJ_STATUS"] != ""].itertuples()
            ],
        }
        for c in COUNTING:
            row[c] = round(float(t[c].sum()), 1)
        row["FG_PCT"] = round(float(t["FGM"].sum() / t["FGA"].sum()), 3) if t["FGA"].sum() else 0
        row["FT_PCT"] = round(float(t["FTM"].sum() / t["FTA"].sum()), 3) if t["FTA"].sum() else 0
        for c in CATS:
            row[f"{c}_Z"] = round(float(t[f"{c}_Z"].sum()), 2)
        row["TOTAL_Z"] = round(float(t["TOTAL_Z"].sum()), 2)
        rows.append(row)

    out = pd.DataFrame(rows)
    for c in CATS:  # 1 = o kategoride ligin en iyisi (TOV zaten ters çevrildi)
        out[f"{c}_RANK"] = out[f"{c}_Z"].rank(ascending=False, method="min").astype(int)

    return {
        "teams": out.sort_values("TOTAL_Z", ascending=False).to_dict(orient="records"),
        "unmatched": unmatched,
        "source": _league.get("source"),
        "exclude_injured": exclude_injured,
        "injury_error": _injury_cache["error"],
    }


_matchup_cache = {}  # (league_id, week) -> (time, data)


def default_league_id():
    """league_id.txt (bot) veya yahoo_config.json'dan varsayılan lig ID."""
    try:
        v = open("league_id.txt", encoding="utf-8").read().strip()
        if v:
            return v
    except FileNotFoundError:
        pass
    try:
        return str(json.load(open("yahoo_config.json", encoding="utf-8")).get("league_id") or "")
    except Exception:
        return ""


@app.get("/api/config")
def get_config():
    return {"league_id": default_league_id()}


_leagues_cache = {"time": 0, "data": None}


@app.get("/api/leagues")
def get_leagues():
    """Hesabın Yahoo NBA ligleri (giriş çerezleriyle, 10 dk önbellek)."""
    if _leagues_cache["data"] is not None and time.time() - _leagues_cache["time"] < 600:
        return _leagues_cache["data"]
    try:
        data = {"leagues": yahoo_web.my_leagues()}
    except Exception as e:
        return {"leagues": [], "error": str(e)}
    _leagues_cache.update(time=time.time(), data=data)
    return data


@app.get("/api/matchups")
def get_matchups(league_id: str = "", week: str = ""):
    """Haftalık eşleşmeler ve kategori skorları (2 dk önbellek).

    Önce Yahoo API (onaylıysa ve lig config'teki ligse), olmazsa Yahoo sayfaları
    giriş çerezleriyle okunur (yahoo_web.py).
    """
    league_id = (league_id or default_league_id()).strip()
    week = week.strip()
    key = (league_id, week)
    cached = _matchup_cache.get(key)
    if cached and time.time() - cached[0] < MATCHUP_CACHE_SECONDS:
        return cached[1]

    if not league_id:
        return {"week": None, "matchups": [], "error": "Lig ID girin."}

    data, errors = None, []
    lg = api_league_for(league_id)
    if lg:
        try:
            data = lg.scoreboard(week or None)
            data["source"] = "yahoo_api"
        except Exception as e:
            errors.append(str(e))

    if data is None:
        try:
            data = yahoo_web.scoreboard(league_id, week or None)
        except Exception as e:
            return {"week": week or None, "matchups": [], "league_id": league_id, "error": str(e)}

    data["league_id"] = league_id
    _matchup_cache[key] = (time.time(), data)
    return data