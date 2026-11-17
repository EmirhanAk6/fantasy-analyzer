"""Yayıncı: bilgisayardaki panel, PUBLISH_LEAGUE_ID ligini yayındaki sitenin veritabanına (Supabase) gönderir.

Veri burada (Yahoo girişin ve nba_api ile) hesaplanır; bulut sadece okur. Böylece Yahoo bilgileri
buluta hiç çıkmaz ve stats.nba.com'un bulut sunucularını engellemesi sorun olmaz.
Sadece içeriği değişen kayıtlar gönderilir.

.env:  PUBLISH_DATABASE_URL=<Supabase bağlantı adresi>   PUBLISH_LEAGUE_ID=37808
Elle:  python -m app.publish        (ilk kurulumda: python -m app.publish --migrate)
"""
import logging
import threading
import time
from datetime import datetime, timezone

from sqlalchemy import create_engine

from app.config import (
    PUBLISH_HISTORY_DAYS,
    PUBLISH_HISTORY_EVERY_SECONDS,
    PUBLISH_INJURY_DAYS,
    PUBLISH_INTERVAL_SECONDS,
    PUBLISH_START_DELAY_SECONDS,
    get_env,
)
from app.db import published, queries
from app.db import session as db
from app.services import leagues, matchups
from app.services.players import attach_owners, build_player_table, to_records
from app.services.rosters import load_rosters
from app.services.season import current_season

log = logging.getLogger("fantazi.publish")
_engine = {"obj": None, "url": None}
_state = {"history_at": 0.0, "last": None}


def target_url():
    return db.normalize_url(get_env("PUBLISH_DATABASE_URL"))


def target_league():
    return (get_env("PUBLISH_LEAGUE_ID") or "").strip()


def enabled():
    return bool(target_url() and target_league())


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


def build_payloads(league_id, existing_keys=(), include_history=False):
    """Gönderilecek kayıtlar {key: data} ve bölüm hataları {bölüm: hata}."""
    payloads, errors = {}, {}

    rosters = None
    try:
        rosters, source = load_rosters(league_id)
        payloads["rosters"] = {"rosters": rosters, "source": source}
    except Exception as e:
        errors["rosters"] = str(e)

    try:
        df, _ = attach_owners(build_player_table(), rosters or {})
        payloads["players"] = to_records(df.drop(columns=["NORM", "SHORT"]))
    except Exception as e:
        errors["players"] = str(e)

    try:
        info = next((lg for lg in leagues.my_leagues() if lg["id"] == league_id), {})
        payloads["league"] = {"name": info.get("name")}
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

    if include_history and db.enabled():
        try:
            payloads["history:players"] = queries.all_player_history(PUBLISH_HISTORY_DAYS)
            payloads["history:injuries"] = queries.all_player_injuries(PUBLISH_INJURY_DAYS)
        except Exception as e:
            errors["history"] = str(e)
    return payloads, errors


def publish(include_history=None):
    """Yayına gönderir. Dönen sözlük: {league_id, sent: [...], errors: {...}}."""
    if not enabled():
        raise RuntimeError(".env içinde PUBLISH_DATABASE_URL ve PUBLISH_LEAGUE_ID gerekli.")
    league_id = target_league()
    engine = _target_engine()
    known = published.hashes(engine, league_id)
    if include_history is None:
        include_history = time.time() - _state["history_at"] >= PUBLISH_HISTORY_EVERY_SECONDS
    payloads, errors = build_payloads(league_id, set(known), include_history)
    if "history:players" in payloads:
        _state["history_at"] = time.time()

    # Değişen bir şey varsa yayın zamanı da güncellenir
    sent = published.write(engine, league_id, payloads, known)
    if sent:
        sent += published.write(engine, league_id, {"meta": {
            "published_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "season": current_season(),
        }}, known)
    result = {"league_id": league_id, "sent": sent, "errors": errors}
    _state["last"] = result
    return result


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
                print(f"📤 Yayın: {len(res['sent'])} kayıt gönderildi"
                      + (f", hatalar: {res['errors']}" if res["errors"] else ""))
            except Exception as e:
                print(f"⚠️  Yayına gönderilemedi: {e}")
            if self._stop.wait(self.interval):
                return
