"""/api/v1: JSON GET uçları. Tam liste ve örnek yanıtlar: /api/docs

Hata durumunda HTTP durum kodu + {"detail": "..."} döner:
  400 geçersiz istek, 422 parametre biçimi hatalı, 404 bulunamadı, 502 dış kaynak (Yahoo/NBA/ESPN) hatası,
  503 veritabanı ayarlı değil veya ulaşılamıyor (geçmiş uçları).
"""
from typing import Literal

from fastapi import APIRouter, HTTPException, Path, Query, Request

from app import schemas
from app.config import CATS, MIN_MINUTES
from app.db import queries
from app.db import session as db
from app.services import leagues, matchups, public
from app.services.injuries import injury_error
from app.services.names import norm
from app.services.categories import league_categories
from app.services.players import apply_categories, attach_owners, build_player_table, player_rows, to_records
from app.services.rosters import default_league_id, load_rosters, yahoo_api_status
from app.services.season import current_season
from app.services.teams import team_summaries

router = APIRouter(prefix="/api/v1")

LEAGUE_ID = Path(pattern=r"^\d+$", description="Yahoo lig ID")
LEAGUE_ID_Q = Query(None, pattern=r"^\d+$", description="Yahoo lig ID (boşsa varsayılan lig)")


def _check_league(league_id):
    """Yayın modunda sadece yayına gönderilmiş ligler vardır."""
    if not (public.enabled() and league_id):
        return
    try:
        found = public.has_league(league_id)
    except Exception as e:
        raise HTTPException(503, f"Veritabanı hatası: {str(e).splitlines()[0]}")
    if not found:
        raise HTTPException(404, "Bu lig yayında değil.")


def _resolve_league(league_id):
    league_id = league_id or default_league_id()
    if not league_id:
        raise HTTPException(400, "Lig seçilmedi ve varsayılan lig yok.")
    return league_id


def _rosters(league_id):
    _check_league(league_id)
    try:
        return load_rosters(league_id)
    except public.NotPublished as e:
        raise HTTPException(503, str(e))
    except ValueError as e:
        raise HTTPException(400, str(e))
    except Exception as e:
        raise HTTPException(502, str(e))


def _player_table():
    try:
        return build_player_table()
    except public.NotPublished as e:
        raise HTTPException(503, str(e))
    except Exception as e:
        raise HTTPException(502, f"NBA istatistikleri alınamadı: {e}")


# ---------- Sistem ----------
@router.get("/health", response_model=schemas.Health, tags=["sistem"])
def health():
    """Sunucu ve veri kaynaklarının durumu."""
    database = db.status()
    if public.enabled() and database["available"]:
        try:
            database["last_snapshot"] = public.last_published()
        except Exception as e:
            database.update(available=False, error=str(e).splitlines()[0])
    elif database["available"]:
        try:
            last = queries.last_snapshot_date()
            database["last_snapshot"] = last.isoformat() if last else None
        except Exception as e:  # tablolar yoksa (migration yapılmamış)
            database.update(available=False, error=str(e).splitlines()[0])
    return {
        "season": current_season(),
        "default_league_id": None if public.enabled() else default_league_id() or None,
        "yahoo_api": yahoo_api_status(),
        "injuries_error": injury_error(),
        "database": database,
    }


@router.get("/config", response_model=schemas.AppConfig, tags=["sistem"])
def config():
    return {
        "season": current_season(),
        # Yayındaki sitede lig adresten seçilir; yayıncının ligi gösterilmez
        "default_league_id": None if public.enabled() else default_league_id() or None,
        "categories": CATS,
        "min_minutes": MIN_MINUTES,
        "public": public.enabled(),
    }


# ---------- Oyuncular ----------
@router.get("/players", response_model=schemas.PlayerList, tags=["oyuncular"])
def list_players(
    league_id: str | None = LEAGUE_ID_Q,
    min_minutes: float = Query(MIN_MINUTES, ge=0, description="Bu dakikanın altındakiler sadece bir fantazi takımdaysa listelenir"),
    fantasy_team: str | None = Query(None, description="Sadece bu fantazi takımın oyuncuları"),
    free_agents: bool = Query(False, description="Sadece boştaki oyuncular"),
    q: str | None = Query(None, description="İsimde arama"),
    sort: str = Query("TOTAL_Z", description="Sıralama sütunu (ör. TOTAL_Z, PTS_ROS, FORM_TREND)"),
    order: Literal["asc", "desc"] = "desc",
    limit: int | None = Query(None, ge=1, le=1000),
    offset: int = Query(0, ge=0),
):
    """Oyuncu tablosu: sezon ortalamaları, Z-skorlar, ROS tahmini, son 15 gün, sakatlık, sahip takım."""
    rosters_error = None
    _check_league(league_id)
    lid = league_id or default_league_id() or None
    try:
        rosters, _ = load_rosters(lid or "") if lid else ({}, None)
    except Exception as e:
        rosters, rosters_error = {}, str(e)

    cats = league_categories(lid) if lid else list(CATS)
    df, _ = attach_owners(apply_categories(_player_table(), cats), rosters)
    df = player_rows(df, min_minutes)
    if fantasy_team:
        df = df[df["FANTASY_TEAM"] == fantasy_team]
    if free_agents:
        df = df[df["FANTASY_TEAM"] == "Free Agent"]
    if q:
        df = df[df["PLAYER_NAME"].map(norm).str.contains(norm(q), regex=False)]
    if sort not in df.columns:
        raise HTTPException(400, f"Bilinmeyen sıralama sütunu: {sort}")
    df = df.sort_values(sort, ascending=order == "asc", na_position="last")

    total = len(df)
    df = df.iloc[offset: offset + limit] if limit else df.iloc[offset:]
    items = to_records(df)
    return {"league_id": lid, "categories": cats, "rosters_error": rosters_error, "total": total, "count": len(items), "items": items}


@router.get("/players/{player_id}", response_model=schemas.Player, tags=["oyuncular"])
def get_player(player_id: int, league_id: str | None = LEAGUE_ID_Q):
    """Tek oyuncu (NBA PLAYER_ID ile). Dakika sınırı uygulanmaz."""
    _check_league(league_id)
    lid = league_id or default_league_id()
    try:
        rosters, _ = load_rosters(lid) if lid else ({}, None)
    except Exception:
        rosters = {}
    df, _ = attach_owners(apply_categories(_player_table(), league_categories(lid) if lid else CATS), rosters)
    row = df[df["PLAYER_ID"] == player_id]
    if row.empty:
        raise HTTPException(404, "Oyuncu bulunamadı.")
    return to_records(row.drop(columns=["NORM", "SHORT"]))[0]


# ---------- Ligler ----------
@router.get("/leagues", response_model=schemas.LeagueList, tags=["ligler"])
def list_leagues():
    """Hesabın Yahoo NBA ligleri (giriş çerezleri gerekir). Yayın modunda yayındaki ligler."""
    try:
        return {"items": leagues.my_leagues()}
    except Exception as e:
        raise HTTPException(502, str(e))


@router.get("/leagues/{league_id}", response_model=schemas.League, tags=["ligler"])
def get_league(league_id: str = LEAGUE_ID):
    """Tek lig. Yayın modunda lig yayında değilse 404 (arayüz o zaman lig isteği açar)."""
    if public.enabled():
        try:
            lg = public.league(league_id)
        except Exception as e:
            raise HTTPException(503, f"Veritabanı hatası: {str(e).splitlines()[0]}")
        if lg is None:
            raise HTTPException(404, "Bu lig yayında değil.")
        return lg
    try:
        found = next((lg for lg in leagues.my_leagues() if lg["id"] == league_id), None)
    except Exception as e:
        print(f"⚠️  Lig listesi alınamadı: {e}")
        found = None
    return found or {"id": league_id, "name": f"Lig {league_id}"}


# ---------- Ziyaretçinin ID ile açtığı ligler (sadece yayın modu) ----------
def _public_only():
    if not public.enabled():
        raise HTTPException(404, "Lig istekleri sadece yayındaki sitede var; panelde menüden ID ile lig aç.")


@router.get("/league-requests/{league_id}", response_model=schemas.LeagueRequestStatus, tags=["ligler"])
def league_request_status(league_id: str = LEAGUE_ID):
    """Lig isteğinin durumu: ready (yayında), pending (sırada), error (açılamadı, ör. özel lig), none (istenmemiş)."""
    _public_only()
    try:
        return public.league_status(league_id)
    except Exception as e:
        raise HTTPException(503, f"Veritabanı hatası: {str(e).splitlines()[0]}")


@router.post("/league-requests", response_model=schemas.LeagueRequestStatus, tags=["ligler"])
def create_league_request(body: schemas.LeagueRequestIn, request: Request):
    """Ligi açma isteği. Bilgisayardaki yayıncı lig herkese açıksa yayına gönderir (genelde 1 dakika içinde)."""
    _public_only()
    from app.security import client_key
    try:
        return public.request_league(body.league_id, client_key(request))
    except public.RequestRejected as e:
        raise HTTPException(429, str(e))
    except Exception as e:
        raise HTTPException(503, f"Veritabanı hatası: {str(e).splitlines()[0]}")


@router.get("/leagues/{league_id}/rosters", response_model=schemas.RosterList, tags=["ligler"])
def league_rosters(league_id: str = LEAGUE_ID):
    """Ligdeki takımlar, puan durumu ve kadrolar."""
    rosters, source = _rosters(league_id)
    items = [
        {
            "name": name,
            "team_id": str(info.get("team_id") or info.get("team_key") or "") or None,
            "rank": info.get("rank"),
            "record": info.get("record"),
            "manager": info.get("manager"),
            "players": info.get("players", []),
        }
        for name, info in rosters.items()
    ]
    return {"league_id": league_id, "source": source, "items": items}


@router.get("/leagues/{league_id}/teams", response_model=schemas.TeamList, tags=["ligler"])
def league_teams(league_id: str = LEAGUE_ID, exclude_injured: bool = Query(False, description="Şu an 'Out' olanları toplamlara katma")):
    """Fantazi takımların kategori toplamları, Z-skorları ve kategori sıraları."""
    rosters, source = _rosters(league_id)
    cats = league_categories(league_id)
    df, unmatched = attach_owners(apply_categories(_player_table(), cats), rosters)
    return {
        "league_id": league_id,
        "categories": cats,
        "source": source,
        "exclude_injured": exclude_injured,
        "injury_error": injury_error(),
        "unmatched": unmatched,
        "items": team_summaries(df, rosters, exclude_injured, cats),
    }


@router.get("/leagues/{league_id}/matchups", response_model=schemas.MatchupList, tags=["ligler"])
def league_matchups(league_id: str = LEAGUE_ID, week: str | None = Query(None, pattern=r"^\d+$", description="Hafta (boşsa güncel hafta)")):
    """Haftalık eşleşmeler ve kategori bazında kazananlar."""
    _check_league(league_id)
    try:
        data = matchups.get_matchups(league_id, week or "")
    except public.NotPublished as e:
        raise HTTPException(503, str(e))
    except ValueError as e:
        raise HTTPException(400, str(e))
    except Exception as e:
        raise HTTPException(502, str(e))
    return {"league_id": league_id, "week": data.get("week"), "source": data.get("source"), "items": data.get("matchups", [])}


# ---------- Geçmiş (veritabanı) ----------
DAYS = Query(30, ge=1, le=400, description="Kaç günlük geçmiş")


def _db_call(fn, *args, public_fn=None):
    """Geçmiş sorgusu. Yayın modunda public_fn (yayına gönderilmiş geçmiş) kullanılır; yoksa bu uç yayında kapalıdır."""
    if public.enabled():
        if public_fn is None:
            raise HTTPException(503, "Bu geçmiş yayında yok.")
        fn = public_fn
    elif not db.enabled():
        raise HTTPException(503, "Veritabanı ayarlı değil (.env içinde DATABASE_URL yok).")
    try:
        return fn(*args)
    except Exception as e:
        raise HTTPException(503, f"Veritabanı hatası: {str(e).splitlines()[0]}")


@router.get("/players/{player_id}/history", response_model=schemas.PlayerHistory, tags=["geçmiş"])
def player_history(player_id: int, days: int = DAYS):
    """Oyuncunun günlük sezon ortalamaları ve Z-skorları (kayıt alınan günler)."""
    name, items = _db_call(queries.player_history, player_id, days, public_fn=public.player_history)
    if name is None:
        raise HTTPException(404, "Oyuncu veritabanında yok.")
    return {"player_id": player_id, "name": name, "days": days, "items": items}


@router.get("/players/{player_id}/injuries", response_model=schemas.PlayerInjuryHistory, tags=["geçmiş"])
def player_injuries(player_id: int, days: int = Query(180, ge=1, le=400)):
    """Oyuncunun sakatlık raporlarında göründüğü günler."""
    return {"player_id": player_id, "days": days, "items": _db_call(queries.player_injuries, player_id, days, public_fn=public.player_injuries)}


@router.get("/leagues/{league_id}/history", response_model=schemas.LeagueHistory, tags=["geçmiş"])
def league_history(league_id: str = LEAGUE_ID, days: int = DAYS):
    """Takımların günlük sıralaması, kaydı ve toplam Z-skoru."""
    _check_league(league_id)
    return {"league_id": league_id, "days": days, "items": _db_call(queries.league_history, league_id, days)}


@router.get("/leagues/{league_id}/matchups/history", response_model=schemas.MatchupHistory, tags=["geçmiş"])
def league_matchup_history(league_id: str = LEAGUE_ID):
    """Kaydedilmiş tüm haftaların eşleşme sonuçları (yeniden eskiye)."""
    _check_league(league_id)
    return {"league_id": league_id, "items": _db_call(queries.matchup_history, league_id)}
