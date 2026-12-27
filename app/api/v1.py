"""/api/v1: JSON uçları (takas oylaması dışında hepsi GET). Tam liste ve örnek yanıtlar: /api/docs

Hata durumunda HTTP durum kodu + {"detail": "..."} döner:
  400 geçersiz istek, 422 parametre biçimi hatalı, 404 bulunamadı, 502 dış kaynak (Yahoo/NBA/ESPN) hatası,
  503 veritabanı ayarlı değil veya ulaşılamıyor (geçmiş uçları).
"""
from datetime import date
from typing import Literal

from fastapi import APIRouter, Header, HTTPException, Path, Query, Request

from app import schemas
from app.config import (
    CATS,
    GAME_LOG_LIMIT,
    GAME_LOG_SEASON_LIMIT,
    MIN_MINUTES,
    VOTE_ADMIN_FAIL_LIMIT,
    VOTE_SNAPSHOT_MAX_BYTES,
    admin_key,
    vote_league_ids,
)
from app.db import queries
from app.db import session as db
from app.services import game_logs, leagues, matchups, public, schedule, trades, votes
from app.services.injuries import injury_error
from app.services.names import norm
from app.services.categories import league_categories
from app.services.roster_slots import league_slots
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
        "vote_league_ids": list(vote_league_ids()),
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
    return {"league_id": lid, "categories": cats, "roster_slots": league_slots(lid), "rosters_error": rosters_error, "total": total, "count": len(items), "items": items}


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


@router.get("/players/{player_id}/games", response_model=schemas.PlayerGames, tags=["oyuncular"])
def player_games(player_id: int, league_id: str | None = LEAGUE_ID_Q,
                 limit: int = Query(GAME_LOG_LIMIT, ge=1, le=GAME_LOG_SEASON_LIMIT)):
    """Oyuncunun bu sezonki son maçları (kutu skor), yeniden eskiye. `limit` oynadığı maç sayısı; tüm sezon için 100."""
    if public.enabled():
        _check_league(league_id)
        try:
            items = public.player_games(player_id, limit, league_id)
        except public.NotPublished as e:
            raise HTTPException(503, str(e))
        except Exception as e:
            raise HTTPException(503, f"Veritabanı hatası: {str(e).splitlines()[0]}")
    else:
        try:
            items = game_logs.player_games(player_id, limit)
        except Exception as e:
            raise HTTPException(502, f"Maç kayıtları alınamadı: {e}")
    return {"player_id": player_id, "items": items}


@router.get("/games", response_model=schemas.BoxDays, tags=["oyuncular"])
def games(start: date | None = Query(None, description="YYYY-AA-GG, ABD Doğu günü"),
          end: date | None = Query(None, description="YYYY-AA-GG, dahil")):
    """Biten maçların kutu skorları, gün gün (en fazla 7 gün). `start` yoksa son maç günü, `end` yoksa sadece `start`."""
    if start is None and end is not None:
        raise HTTPException(400, "end için start da gerekli.")
    if start and end and not 0 <= (end - start).days < 7:
        raise HTTPException(400, "Aralık 1-7 gün olmalı.")
    try:
        return game_logs.games_between(start and start.isoformat(), end and end.isoformat())
    except public.NotPublished as e:
        raise HTTPException(503, str(e))
    except Exception as e:
        raise HTTPException(503 if public.enabled() else 502, f"Oynanan maçlar alınamadı: {str(e).splitlines()[0] if str(e) else e!r}")


@router.get("/schedule", response_model=schemas.Schedule, tags=["oyuncular"])
def nba_schedule():
    """Normal sezon takvimi: [tarih (ABD Doğu), ev, deplasman, başlangıç (UTC)]."""
    try:
        return schedule.season_schedule()
    except public.NotPublished as e:
        raise HTTPException(503, str(e))
    except Exception as e:
        raise HTTPException(502, f"Maç takvimi alınamadı: {e}")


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


# ---------- "Güncelle" düğmesi (sadece yayın modu) ----------
def _refresh_call(league_id, fn, *args):
    if not public.enabled():
        raise HTTPException(404, "Güncelleme isteği sadece yayındaki sitede var; panel veriyi doğrudan okur.")
    _check_league(league_id)
    try:
        return fn(league_id, *args)
    except public.RequestRejected as e:
        raise HTTPException(429, str(e))
    except Exception as e:
        raise HTTPException(503, f"Veritabanı hatası: {str(e).splitlines()[0]}")


@router.get("/leagues/{league_id}/refresh", response_model=schemas.LeagueRefreshStatus, tags=["ligler"])
def league_refresh_status(league_id: str = LEAGUE_ID):
    """Ligin son güncellenme zamanı, bekleyen güncelleme ve yayıncının açık olup olmadığı."""
    return _refresh_call(league_id, public.refresh_status)


@router.post("/leagues/{league_id}/refresh", response_model=schemas.LeagueRefreshStatus, tags=["ligler"])
def request_league_refresh(request: Request, league_id: str = LEAGUE_ID):
    """Kadro ve eşleşmeleri Yahoo'dan yeniden okuma isteği; bilgisayardaki yayıncı işler."""
    from app.security import client_key
    return _refresh_call(league_id, public.request_refresh, client_key(request))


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
def league_teams(league_id: str = LEAGUE_ID):
    """Fantazi takımların kategori toplamları, Z-skorları ve kategori sıraları."""
    rosters, source = _rosters(league_id)
    cats = league_categories(league_id)
    df, unmatched = attach_owners(apply_categories(_player_table(), cats), rosters)
    return {
        "league_id": league_id,
        "categories": cats,
        "source": source,
        "injury_error": injury_error(),
        "unmatched": unmatched,
        "items": team_summaries(df, rosters, cats),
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


@router.get("/leagues/{league_id}/trades", response_model=schemas.TradeReport, tags=["ligler"])
def league_trades(league_id: str = LEAGUE_ID):
    """Takas karnesi: bu sezonun takasları ve oyuncuların takastan sonraki toplam istatistikleri (yeniden eskiye)."""
    _check_league(league_id)
    try:
        return {"league_id": league_id, "items": trades.report(league_id)}
    except Exception as e:
        raise HTTPException(503 if public.enabled() else 502, f"Takaslar okunamadı: {str(e).splitlines()[0]}")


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


# ---------- Takas oylaması (VOTE_LEAGUE_ID) ----------
# Kişisel link anahtarı X-Vote-Token, yönetici anahtarı X-Admin-Key başlığıyla gelir (adreste değil: sunucu kayıtlarına düşmesin).
def _vote_call(fn, *args, **kwargs):
    try:
        return fn(*args, **kwargs)
    except votes.VoteError as e:
        raise HTTPException(e.status, str(e))
    except public.NotPublished as e:
        raise HTTPException(503, str(e))
    except HTTPException:
        raise
    except Exception as e:
        print(f"⚠️  Oylama hatası: {e}")
        raise HTTPException(503, f"Veritabanı hatası: {str(e).splitlines()[0]}")


def _voter(token, device):
    return _vote_call(votes.identify, token, device)


_admin_fails = {}  # adres -> [hatalı deneme zamanları]


def _admin(request: Request, key: str | None):
    """Yönetici anahtarı kontrolü; bir adresten saatte VOTE_ADMIN_FAIL_LIMIT hatalı denemeden sonra kilit."""
    import secrets
    import time

    from app.security import client_key

    expected = admin_key()
    if not expected:
        raise HTTPException(404, "Yönetici işlemleri kapalı (ADMIN_KEY ayarlı değil).")
    ip, now = client_key(request), time.time()
    recent = [t for t in _admin_fails.get(ip, []) if now - t < 3600]
    if len(recent) >= VOTE_ADMIN_FAIL_LIMIT:
        raise HTTPException(429, "Çok fazla hatalı deneme. Bir saat sonra tekrar dene.")
    if not key or not secrets.compare_digest(key.encode(), expected.encode()):
        _admin_fails[ip] = recent + [now]
        if len(_admin_fails) > 10000:
            _admin_fails.clear()
        raise HTTPException(403, "Yönetici anahtarı hatalı.")
    _admin_fails.pop(ip, None)


@router.get("/vote/me", response_model=schemas.VoterMe, tags=["oylama"])
def vote_me(x_vote_token: str | None = Header(None), x_device_id: str | None = Header(None)):
    """Kişisel linkin sahibi ve ligin oylamaları (açıkken sonuçlar gizli). İlk açılışta link bu cihaza bağlanır."""
    me = _voter(x_vote_token, x_device_id)
    return {**me, "polls": _vote_call(votes.list_polls, me["league_id"], me)}


@router.get("/polls/{poll_id}", response_model=schemas.Poll, tags=["oylama"])
def get_poll(poll_id: int, request: Request, x_vote_token: str | None = Header(None),
             x_device_id: str | None = Header(None), x_admin_key: str | None = Header(None)):
    """Oylamanın ayrıntısı (anlık görüntü dahil). Kişisel link (+ cihaz) ya da yönetici anahtarı gerekir."""
    if x_vote_token:
        return _vote_call(votes.get_poll, poll_id, _voter(x_vote_token, x_device_id))
    _admin(request, x_admin_key)
    return _vote_call(votes.get_poll, poll_id, admin=True)


@router.post("/polls/{poll_id}/vote", response_model=schemas.Poll, status_code=201, tags=["oylama"])
def post_vote(poll_id: int, body: schemas.VoteIn, request: Request, x_vote_token: str | None = Header(None),
              x_device_id: str | None = Header(None)):
    """Tek seferlik oy: verildikten sonra değiştirilemez (ikinci deneme 409)."""
    from app.security import client_key

    me = _voter(x_vote_token, x_device_id)
    return _vote_call(votes.cast_vote, poll_id, me, body.vote, body.reason, client_key(request), body.veto_reason)


@router.get("/admin/polls", response_model=schemas.PollList, tags=["oylama"])
def admin_polls(request: Request, league_id: str = Query(pattern=r"^\d+$"), x_admin_key: str | None = Header(None)):
    """Ligin oylamaları. Yönetici kimin oy kullandığını görür, açık oylamada kimin ne oy verdiğini ve sonucu göremez."""
    _admin(request, x_admin_key)
    return {"items": _vote_call(votes.list_polls, league_id, admin=True)}


@router.post("/admin/polls", response_model=schemas.Poll, status_code=201, tags=["oylama"])
def admin_create_poll(body: schemas.PollIn, request: Request, x_admin_key: str | None = Header(None)):
    """Takası oylamaya açar (süre `duration_hours`, varsayılan 24 saat). Anlık görüntü arayüzden gelir: oyuncu istatistikleri, maçlar, sakatlıklar."""
    _admin(request, x_admin_key)
    import json

    if len(json.dumps(body.snapshot)) > VOTE_SNAPSHOT_MAX_BYTES:
        raise HTTPException(413, "Anlık görüntü çok büyük.")
    _check_league(body.league_id)
    poll_id = _vote_call(votes.create_poll, body.league_id, body.team_a, body.team_b,
                         [p.model_dump() for p in body.players_a], [p.model_dump() for p in body.players_b], body.snapshot, body.duration_hours)
    return _vote_call(votes.get_poll, poll_id, admin=True)


@router.get("/admin/polls/{poll_id}/check", response_model=schemas.PollCheck, tags=["oylama"])
def admin_check_poll(poll_id: int, request: Request, league_id: str = Query(pattern=r"^\d+$"),
                     x_admin_key: str | None = Header(None)):
    """Açık oylama şimdi bitse geçer mi? Sadece geçer/geçmez; onay/veto sayıları ve kimin ne oy verdiği verilmez."""
    _admin(request, x_admin_key)
    return _vote_call(votes.check_poll, poll_id, league_id)


@router.post("/admin/polls/{poll_id}/cancel", response_model=schemas.Poll, tags=["oylama"])
def admin_cancel_poll(poll_id: int, request: Request, league_id: str = Query(pattern=r"^\d+$"),
                      x_admin_key: str | None = Header(None)):
    _admin(request, x_admin_key)
    return _vote_call(votes.cancel_poll, poll_id, league_id)


@router.get("/admin/managers", response_model=schemas.ManagerList, tags=["oylama"])
def admin_managers(request: Request, league_id: str = Query(pattern=r"^\d+$"), x_admin_key: str | None = Header(None)):
    """Takımlar ve kişisel link durumları."""
    _admin(request, x_admin_key)
    _check_league(league_id)
    return {"items": _vote_call(votes.managers, league_id)}


@router.post("/admin/managers", response_model=schemas.ManagerSaved, tags=["oylama"])
def admin_save_manager(body: schemas.ManagerIn, request: Request, x_admin_key: str | None = Header(None)):
    """Görünen adı kaydeder; ilk kez ya da rotate=true ise yeni link anahtarı üretir (yanıtta bir kez görünür).
    reset_device=true: link yeni cihazda açılabilsin (telefon değişti, tarayıcı verisi silindi)."""
    _admin(request, x_admin_key)
    _check_league(body.league_id)
    return _vote_call(votes.save_manager, body.league_id, body.team_key, body.display_name, body.rotate, body.reset_device)


@router.get("/admin/vote-rule", response_model=schemas.VoteRule, tags=["oylama"])
def admin_vote_rule(request: Request, league_id: str = Query(pattern=r"^\d+$"), x_admin_key: str | None = Header(None)):
    """Kademeli geçme kuralı: kullanılan oy sayısına göre gereken onay."""
    _admin(request, x_admin_key)
    _check_league(league_id)
    return _vote_call(votes.get_rule, league_id)


@router.post("/admin/vote-rule", response_model=schemas.VoteRule, tags=["oylama"])
def admin_save_vote_rule(body: schemas.VoteRuleIn, request: Request, x_admin_key: str | None = Header(None)):
    """Kuralı kaydeder (rule=null → varsayılan). Sadece bundan sonra açılan oylamalar etkilenir."""
    _admin(request, x_admin_key)
    _check_league(body.league_id)
    rule = None if body.rule is None else [t.model_dump() for t in body.rule]
    return _vote_call(votes.save_rule, body.league_id, rule)
