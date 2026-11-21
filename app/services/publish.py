"""Yayıncı: bilgisayardaki panel, PUBLISH_LEAGUE_ID'deki ligleri yayındaki sitenin veritabanına (Supabase) gönderir.

Veri burada (Yahoo girişin ve nba_api ile) hesaplanır; bulut sadece okur. Böylece Yahoo bilgileri
buluta hiç çıkmaz ve stats.nba.com'un bulut sunucularını engellemesi sorun olmaz.
Sadece içeriği değişen kayıtlar gönderilir. Oyuncu tablosu ve geçmiş liglerden bağımsızdır, bir kez
PUBLISH_SHARED_ID altında gönderilir; her lig için sadece kadro, lig adı ve eşleşmeler gönderilir.

.env:  PUBLISH_DATABASE_URL=<Supabase bağlantı adresi>   PUBLISH_LEAGUE_ID=37808,12345
Elle:  python -m app.publish        (ilk kurulumda: python -m app.publish --migrate)
"""
import logging
import threading
import time
from datetime import datetime, timezone

from sqlalchemy import create_engine

from app.config import (
    PUBLISH_HISTORY_DAYS,
    PUBLISH_SHARED_ID,
    PUBLISH_HISTORY_EVERY_SECONDS,
    PUBLISH_INJURY_DAYS,
    PUBLISH_INTERVAL_SECONDS,
    PUBLISH_START_DELAY_SECONDS,
    get_env,
)
from app.db import published, queries
from app.db import session as db
from app.services import leagues, matchups
from app.services.players import build_player_table, to_records
from app.services.rosters import load_rosters
from app.services.season import current_season
from app.sources import yahoo_web

log = logging.getLogger("fantazi.publish")
_engine = {"obj": None, "url": None}
_state = {"history_at": 0.0, "last": None}


def target_url():
    return db.normalize_url(get_env("PUBLISH_DATABASE_URL"))


def target_leagues():
    """PUBLISH_LEAGUE_ID: virgülle ayrılmış lig ID'leri (ör. 37808,12345). Sıra korunur, tekrarlar atılır."""
    ids = [x.strip() for x in (get_env("PUBLISH_LEAGUE_ID") or "").split(",")]
    return list(dict.fromkeys(x for x in ids if x.isdigit()))


def enabled():
    return bool(target_url() and target_leagues())


def _target_engine():
    url = target_url()
    if _engine["obj"] is None or _engine["url"] != url:
        _engine.update(obj=create_engine(url, pool_pre_ping=True), url=url)
    return _engine["obj"]


def set_target_engine(engine):
    """Testler için."""
    _engine.update(obj=engine, url=target_url())


def _week_number(data):
    w = str(data.get("week") or "")
    return int(w) if w.isdigit() else None


def build_shared_payloads(include_history=False):
    """Liglerden bağımsız kayıtlar (oyuncu tablosu, geçmiş): {key: data}, {bölüm: hata}.
    Sahip takım (FANTASY_TEAM) burada yok; site her ligin kadrosuyla kendisi ekler."""
    payloads, errors = {}, {}
    try:
        payloads["players"] = to_records(build_player_table().drop(columns=["NORM", "SHORT"]))
    except Exception as e:
        errors["players"] = str(e)
    if include_history and db.enabled():
        try:
            payloads["history:players"] = queries.all_player_history(PUBLISH_HISTORY_DAYS)
            payloads["history:injuries"] = queries.all_player_injuries(PUBLISH_INJURY_DAYS)
        except Exception as e:
            errors["history"] = str(e)
    return payloads, errors


def _league_name(league_id):
    """Hesabın liglerinde varsa oradan, yoksa (üyesi olunmayan lig) lig sayfasından."""
    try:
        info = next((lg for lg in leagues.my_leagues() if lg["id"] == league_id), None)
        if info:
            return info.get("name")
    except Exception as e:
        print(f"⚠️  Lig listesi alınamadı: {e}")
    return yahoo_web.league_name(league_id)


def build_payloads(league_id, existing_keys=()):
    """Bir ligin kayıtları {key: data} ve bölüm hataları {bölüm: hata}."""
    payloads, errors = {}, {}

    try:
        rosters, source = load_rosters(league_id)
        payloads["rosters"] = {"rosters": rosters, "source": source}
    except Exception as e:
        errors["rosters"] = str(e)

    try:
        payloads["league"] = {"name": _league_name(league_id)}
    except Exception as e:
        errors["league"] = str(e)
        if "league" not in existing_keys:
            payloads["league"] = {"name": None}

    try:
        current = matchups.get_matchups(league_id, "")
        payloads["matchups:current"] = current
        week = _week_number(current)
        if week:
            payloads[f"matchups:week:{week}"] = current
            # Geçmiş haftalar bitti; yayında olmayanlar bir kez gönderilir
            for w in range(1, week):
                if f"matchups:week:{w}" not in existing_keys:
                    payloads[f"matchups:week:{w}"] = matchups.get_matchups(league_id, str(w))
    except Exception as e:
        errors["matchups"] = str(e)
    return payloads, errors


def _write(engine, league_id, payloads):
    """Değişenleri yazar; bir şey değiştiyse yayın zamanını da günceller. Yazılan anahtarlar."""
    known = published.hashes(engine, league_id)
    sent = published.write(engine, league_id, payloads, known)
    if sent:
        sent += published.write(engine, league_id, {"meta": {
            "published_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "season": current_season(),
        }}, known)
    return sent


def publish(include_history=None):
    """Ortak veriyi ve PUBLISH_LEAGUE_ID'deki her ligi yayına gönderir.
    Dönen sözlük: {sent: {league_id: [...]}, errors: {league_id: {bölüm: hata}}} (ortak veri: PUBLISH_SHARED_ID).
    Bir ligin hatası diğerlerini durdurmaz."""
    if not enabled():
        raise RuntimeError(".env içinde PUBLISH_DATABASE_URL ve PUBLISH_LEAGUE_ID gerekli.")
    engine = _target_engine()
    if include_history is None:
        include_history = time.time() - _state["history_at"] >= PUBLISH_HISTORY_EVERY_SECONDS

    sent, errors = {}, {}
    payloads, errs = build_shared_payloads(include_history)
    if "history:players" in payloads:
        _state["history_at"] = time.time()
    sent[PUBLISH_SHARED_ID] = _write(engine, PUBLISH_SHARED_ID, payloads)
    if errs:
        errors[PUBLISH_SHARED_ID] = errs

    for league_id in target_leagues():
        try:
            payloads, errs = build_payloads(league_id, set(published.hashes(engine, league_id)))
            sent[league_id] = _write(engine, league_id, payloads)
        except Exception as e:
            sent[league_id], errs = [], {"yayın": str(e)}
        if errs:
            errors[league_id] = errs

    result = {"sent": sent, "errors": errors}
    _state["last"] = result
    return result


def remove_league(league_id):
    """Ligi yayından kaldırır (tüm kayıtları silinir). Silinen kayıt sayısı."""
    return published.delete_league(_target_engine(), league_id)


def last_result():
    return _state["last"]


class PublishScheduler:
    """Panel açıkken arka planda düzenli olarak yayına gönderir (PUBLISH_* ayarlıysa)."""

    def __init__(self, interval=PUBLISH_INTERVAL_SECONDS, delay=PUBLISH_START_DELAY_SECONDS):
        self.interval, self.delay = interval, delay
        self._stop = threading.Event()
        self._thread = None

    def start(self):
        if not enabled() or self._thread:
            return
        self._thread = threading.Thread(target=self._run, name="publish", daemon=True)
        self._thread.start()

    def stop(self):
        self._stop.set()

    def _run(self):
        if self._stop.wait(self.delay):
            return
        while not self._stop.is_set():
            try:
                res = publish()
                n = sum(len(keys) for keys in res["sent"].values())
                print(f"📤 Yayın: {n} kayıt gönderildi ({len(res['sent']) - 1} lig)"
                      + (f", hatalar: {res['errors']}" if res["errors"] else ""))
            except Exception as e:
                print(f"⚠️  Yayına gönderilemedi: {e}")
            if self._stop.wait(self.interval):
                return
