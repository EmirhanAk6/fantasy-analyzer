"""Yayın modu (buluttaki site): veri sadece veritabanındaki yayın kayıtlarından okunur.

PUBLIC_LEAGUE_ID ayarlıysa açıktır. Yahoo, NBA ve ESPN'e hiç bağlanılmaz; veriyi bilgisayardaki
panel (app/services/publish.py) gönderir. Menüde sadece öne çıkan ligler (PUBLISH_FEATURED_LEAGUE_ID) görünür;
PUBLIC_LEAGUE_ID yayın modunu açar ve sitede gizli kalır (adres vermeden yapılan isteklerin ligi). Oyuncu tablosu ve geçmiş liglerden bağımsızdır (PUBLISH_SHARED_ID).

Yazma: ziyaretçi ID ile lig açınca league_requests, "Güncelle"ye basınca league_refreshes tablosuna istek yazılır; yayıncı işler.
"""
import math
import threading
import time
from datetime import date, timedelta

import pandas as pd

from app.config import (
    GAME_LOG_LIMIT,
    PUBLIC_CHECK_SECONDS,
    PUBLISH_SHARED_ID,
    PUBLISHER_OFFLINE_SECONDS,
    REFRESH_COOLDOWN_SECONDS,
    REFRESH_MAX_PENDING,
    REFRESH_PER_IP_HOUR,
    REQUEST_MAX_PENDING,
    REQUEST_MAX_TOTAL,
    REQUEST_PER_IP_HOUR,
    REQUEST_RETRY_SECONDS,
    REQUEST_SEEN_EVERY_SECONDS,
    public_league_id,
)
from app.db import published, refreshes
from app.db import requests as lreq
from app.db import session as db
from app.services.names import norm, short_key

_cache = {}  # (league_id, key) -> {"hash", "data", "checked"}
_leagues = {"data": None, "checked": 0.0}  # öne çıkan + bilinen ligler {id: {name, featured}}
_lock = threading.Lock()


class NotPublished(RuntimeError):
    """İstenen veri henüz yayına gönderilmemiş."""


def enabled():
    return bool(public_league_id())


def default_league():
    return public_league_id()


def _engine():
    engine = db.get_engine()
    if engine is None:
        raise RuntimeError("Yayın modu için DATABASE_URL gerekli.")
    return engine


def get(key, league_id=None, required=True):
    """Yayın kaydını döndürür. PUBLIC_CHECK_SECONDS'ta bir sadece özet sorgulanır, değiştiyse veri indirilir."""
    data = _fetch(league_id or default_league(), key)
    if data is None and required:
        raise NotPublished("Veri henüz yayınlanmadı. Bilgisayardaki panelin açık olduğundan emin ol.")
    return data


def _shared(key, required=True):
    """Liglerden bağımsız kayıt. Eski yayıncı bunu varsayılan ligin altına yazıyordu; o da denenir."""
    data = get(key, PUBLISH_SHARED_ID, required=False)
    if data is None:
        data = get(key, default_league(), required=required)
    return data


def _fetch(league_id, key):
    now = time.time()
    ck = (league_id, key)
    entry = _cache.get(ck)
    if entry and now - entry["checked"] < PUBLIC_CHECK_SECONDS:
        return entry["data"]
    engine = _engine()
    with _lock:
        entry = _cache.get(ck)
        if entry and now - entry["checked"] < PUBLIC_CHECK_SECONDS:
            return entry["data"]
        h = published.read_hash(engine, league_id, key)
        if entry and h == entry["hash"]:
            entry["checked"] = now
            return entry["data"]
        data, h = published.read(engine, league_id, key) if h else (None, None)
        _cache[ck] = {"hash": h, "data": data, "checked": now}
        return data


def clear_cache():
    _cache.clear()
    _leagues.update(data=None, checked=0.0)
    _ip_requests.clear()
    _ip_refreshes.clear()
    _seen_refresh.clear()


# ---------- Ligler ----------
def _published_leagues():
    """{league_id: {name, featured}} (PUBLIC_CHECK_SECONDS önbellek)."""
    now = time.time()
    if _leagues["data"] is None or now - _leagues["checked"] >= PUBLIC_CHECK_SECONDS:
        infos = published.league_infos(_engine())
        infos.pop(PUBLISH_SHARED_ID, None)
        _leagues.update(data=infos, checked=now)
    return _leagues["data"]


def _league_info(league_id):
    """Yayındaki ligin bilgisi ya da None. Önbellekte yoksa doğrudan bakılır:
    ziyaretçinin istediği lig az önce yayına gönderilmiş olabilir."""
    infos = _published_leagues()
    if league_id not in infos and league_id != PUBLISH_SHARED_ID:
        info = published.league_info(_engine(), league_id)
        if info:
            infos[league_id] = info
    return infos.get(league_id)


def has_league(league_id):
    """Varsayılan lig (henüz gönderilmemiş olsa da) ve yayına gönderilmiş ligler vardır."""
    return league_id == default_league() or _league_info(league_id) is not None


def _league(league_id, info):
    # Ziyaretçiler başka kişiler: "Benim takımım" bilgisi yayında gösterilmez
    info = info or {"name": None, "featured": False}
    return {"id": league_id, "name": info["name"] or f"Lig {league_id}", "my_team_id": None, "my_team_name": None,
            "featured": bool(info["featured"])}


def league(league_id):
    """Tek lig ya da yayında değilse None."""
    if not has_league(league_id):
        return None
    return _league(league_id, _league_info(league_id))


def roster_slots(league_id):
    """Yayındaki ligin kadro yerleri ya da None (yayıncı henüz göndermediyse)."""
    return get("roster_slots", league_id, required=False)


def leagues():
    """Öne çıkan ligler (PUBLISH_FEATURED_LEAGUE_ID), ada göre. Diğer ligler listelenmez, ID ile açılır."""
    infos = {lid: i for lid, i in _published_leagues().items() if i["featured"]}
    return [_league(lid, infos[lid]) for lid in sorted(infos, key=lambda lid: (infos[lid]["name"] or "").lower())]


# ---------- Ziyaretçinin ID ile açtığı ligler ----------
_ip_requests = {}  # adres -> [yeni istek zamanları]


class RequestRejected(ValueError):
    """İstek sınırlara takıldı (HTTP 429)."""


def league_status(league_id):
    """{league_id, status: ready|pending|error|none, error, queue}"""
    if has_league(league_id):
        return {"league_id": league_id, "status": "ready", "error": None, "queue": None}
    engine = _engine()
    r = lreq.get(engine, league_id)
    if r is None:
        return {"league_id": league_id, "status": "none", "error": None, "queue": None}
    return {"league_id": league_id, "status": r["status"], "error": r["error"],
            "queue": lreq.queue_position(engine, league_id)}


def request_league(league_id, client):
    """Ligi yayıncının kuyruğuna ekler (yayındaysa sadece açılış zamanını günceller). Durumu döndürür."""
    engine = _engine()
    if has_league(league_id):
        if lreq.get(engine, league_id):
            lreq.request(engine, league_id, REQUEST_RETRY_SECONDS, REQUEST_SEEN_EVERY_SECONDS)
        return league_status(league_id)
    existing = lreq.get(engine, league_id)
    is_new = existing is None or (existing["status"] == lreq.ERROR and
                                  time.time() - existing["requested_at"].timestamp() >= REQUEST_RETRY_SECONDS)
    if is_new:
        now = time.time()
        recent = [t for t in _ip_requests.get(client, []) if now - t < 3600]
        if len(recent) >= REQUEST_PER_IP_HOUR:
            raise RequestRejected("Bir saatte çok fazla yeni lig açtın. Biraz sonra tekrar dene.")
        if lreq.count(engine, lreq.PENDING) >= REQUEST_MAX_PENDING:
            raise RequestRejected("Şu an çok fazla lig sırada. Birkaç dakika sonra tekrar dene.")
        if existing is None and lreq.count(engine) >= REQUEST_MAX_TOTAL:
            raise RequestRejected("Yeni lig eklenemiyor: sitenin lig sınırı doldu.")
        _ip_requests[client] = recent + [now]
        if len(_ip_requests) > 10000:
            _ip_requests.clear()
    lreq.request(engine, league_id, REQUEST_RETRY_SECONDS, REQUEST_SEEN_EVERY_SECONDS)
    return league_status(league_id)


# ---------- "Güncelle" düğmesi ----------
_ip_refreshes = {}  # adres -> [güncelleme isteği zamanları]
_seen_refresh = {}  # league_id -> sitenin gördüğü son güncelleme zamanı


def _age(dt):
    """dt'den bu yana geçen saniye (yoksa sonsuz)."""
    return math.inf if dt is None else max(0.0, time.time() - dt.timestamp())


def _expire(league_id):
    """Ligin kayıtları bir sonraki istekte veritabanından kontrol edilsin (PUBLIC_CHECK_SECONDS beklenmez)."""
    with _lock:
        for (lid, _), entry in _cache.items():
            if lid == league_id:
                entry["checked"] = 0.0


def refresh_status(league_id):
    """{league_id, status: idle|pending|error, error, refreshed_at, retry_in, publisher_online}"""
    engine = _engine()
    r = refreshes.get(engine, league_id) or {}
    refreshed_at = r.get("refreshed_at")
    if refreshed_at and _seen_refresh.get(league_id) != refreshed_at:
        _expire(league_id)
        _seen_refresh[league_id] = refreshed_at
    pending = r.get("status") == refreshes.PENDING
    wait = REFRESH_COOLDOWN_SECONDS - min(_age(refreshed_at), _age(r.get("finished_at")))
    shown = refreshed_at.isoformat() if refreshed_at else (get("meta", league_id, required=False) or {}).get("published_at")
    return {
        "league_id": league_id,
        "status": r.get("status") or refreshes.IDLE,
        "error": None if pending else r.get("error"),
        "refreshed_at": shown,
        "retry_in": 0 if pending else math.ceil(max(0.0, wait)),  # hiç güncellenmemiş ligde wait = -sonsuz
        "publisher_online": _age(refreshes.publisher_seen_at(engine)) < PUBLISHER_OFFLINE_SECONDS,
    }


def request_refresh(league_id, client):
    """Yayındaki ligi güncelleme kuyruğuna ekler. Zaten sıradaysa ya da az önce güncellendiyse yeni istek açılmaz."""
    engine = _engine()
    status = refresh_status(league_id)
    if status["status"] == refreshes.PENDING or status["retry_in"] > 0:
        return status
    now = time.time()
    recent = [t for t in _ip_refreshes.get(client, []) if now - t < 3600]
    if len(recent) >= REFRESH_PER_IP_HOUR:
        raise RequestRejected("Bir saatte çok fazla güncelleme istedin. Biraz sonra tekrar dene.")
    if refreshes.count_pending(engine) >= REFRESH_MAX_PENDING:
        raise RequestRejected("Şu an çok fazla lig güncelleme sırasında. Birkaç dakika sonra tekrar dene.")
    if len(_ip_refreshes) > 10000:
        _ip_refreshes.clear()
    _ip_refreshes[client] = recent + [now]
    refreshes.request(engine, league_id)
    # Ziyaretçinin açtığı lig kullanılıyor: 15 dakikalık gönderimde kalsın
    if lreq.get(engine, league_id):
        lreq.request(engine, league_id, REQUEST_RETRY_SECONDS, REQUEST_SEEN_EVERY_SECONDS)
    return refresh_status(league_id)


# ---------- Canlı uçların karşılıkları ----------
def player_table():
    """build_player_table() ile aynı biçimde DataFrame (NORM/SHORT dahil)."""
    df = pd.DataFrame(_shared("players"))
    df["NORM"] = df["PLAYER_NAME"].map(norm)
    df["SHORT"] = df["NORM"].map(short_key)
    return df


def rosters(league_id):
    data = get("rosters", league_id)
    return data["rosters"], data.get("source")


def matchups(league_id, week=""):
    key = f"matchups:week:{week}" if week else "matchups:current"
    data = get(key, league_id, required=False)
    if data is None:
        if week:
            raise ValueError(f"{week}. hafta yayında yok.")
        raise NotPublished("Eşleşmeler henüz yayınlanmadı.")
    return data


# ---------- Geçmiş ----------
def _since(days):
    return (date.today() - timedelta(days=days)).isoformat()


def player_history(player_id, days):
    """(oyuncu adı, kayıtlar) ya da (None, [])."""
    data = _shared("history:players", required=False)
    if data is None:
        raise NotPublished("Oyuncu geçmişi henüz yayınlanmadı.")
    entry = data.get(str(player_id))
    if not entry:
        return None, []
    since = _since(days)
    return entry["name"], [r for r in entry["items"] if r["date"] >= since]


def player_injuries(player_id, days):
    data = _shared("history:injuries", required=False) or {}
    since = _since(days)
    return [r for r in data.get(str(player_id), []) if r["date"] >= since]


def player_games(player_id, limit, league_id=None):
    """Yayındaki maç kayıtları: ortak kayıt (herkes); eski yayıncı sadece oylama liginin kadrosunu lig altına yazıyordu."""
    from app.services.game_logs import expand_season, limit_rows

    if limit > GAME_LOG_LIMIT:  # tüm sezon (oyuncu penceresi); eski yayıncıda yoksa son maçlara düşer
        season = get("season_games", PUBLISH_SHARED_ID, required=False)
        if season is not None:
            return limit_rows(expand_season(season, player_id), limit)
    data = get("game_logs", PUBLISH_SHARED_ID, required=False)
    if data is None and league_id:
        data = get("game_logs", league_id, required=False)
    if data is None:
        raise NotPublished("Maç kayıtları henüz yayınlanmadı.")
    return limit_rows(data.get(str(player_id)) or [], limit)


def box_dates():
    """Kutu skoru yayında olan günler (ortak kayıt "box:days")."""
    data = get("box:days", PUBLISH_SHARED_ID, required=False)
    if data is None:
        raise NotPublished("Oynanan maçlar henüz yayınlanmadı.")
    return data


def box_day(day):
    return get(f"box:{day}", PUBLISH_SHARED_ID, required=False) or []


def schedule():
    """Yayındaki NBA takvimi (ortak kayıt)."""
    data = get("schedule", PUBLISH_SHARED_ID, required=False)
    if data is None:
        raise NotPublished("Maç takvimi henüz yayınlanmadı.")
    return data


def last_published():
    meta = _shared("meta", required=False) or {}
    return meta.get("published_at")
