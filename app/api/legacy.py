"""Eski uçlar: mevcut index.html bunları kullanıyor. Yanıt biçimleri değiştirilmedi.

Yeni React arayüzü /api/v1 uçlarına geçince bu dosya kaldırılacak.
"""
from fastapi import APIRouter

from app.services import leagues, matchups
from app.services.injuries import injury_error
from app.services.players import attach_owners, build_player_table, player_rows, to_records
from app.services.rosters import default_league_id, load_rosters
from app.services.teams import team_summaries

router = APIRouter(prefix="/api", include_in_schema=False)


@router.get("/stats")
def get_stats(league_id: str = ""):
    try:
        rosters, _ = load_rosters(league_id)
    except Exception:
        rosters = {}  # Yahoo'ya ulaşılamazsa oyuncu tablosu yine çalışsın
    df, _ = attach_owners(build_player_table(), rosters)
    return to_records(player_rows(df))


@router.get("/teams")
def get_teams(exclude_injured: bool = False, league_id: str = ""):
    """exclude_injured=true -> şu an 'Out' olan oyuncular takım toplamına katılmaz."""
    try:
        rosters, source = load_rosters(league_id)
    except Exception as e:
        return {"teams": [], "unmatched": [], "error": str(e)}
    if not rosters:
        return {"teams": [], "unmatched": [], "error": "Ligde takım bulunamadı."}

    df, unmatched = attach_owners(build_player_table(), rosters)
    return {
        "teams": team_summaries(df, rosters, exclude_injured),
        "unmatched": unmatched,
        "source": source,
        "exclude_injured": exclude_injured,
        "injury_error": injury_error(),
    }


@router.get("/config")
def get_config():
    return {"league_id": default_league_id()}


@router.get("/leagues")
def get_leagues():
    """Hesabın Yahoo NBA ligleri (giriş çerezleriyle, 10 dk önbellek)."""
    try:
        return {"leagues": leagues.my_leagues()}
    except Exception as e:
        return {"leagues": [], "error": str(e)}


@router.get("/matchups")
def get_matchups(league_id: str = "", week: str = ""):
    """Haftalık eşleşmeler ve kategori skorları (2 dk önbellek)."""
    league_id = (league_id or default_league_id()).strip()
    week = week.strip()
    if not league_id:
        return {"week": None, "matchups": [], "error": "Lig ID girin."}
    try:
        return matchups.get_matchups(league_id, week)
    except Exception as e:
        return {"week": week or None, "matchups": [], "league_id": league_id, "error": str(e)}
