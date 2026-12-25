"""Yayıncı: bilgisayardaki panel, PUBLISH_LEAGUE_ID'deki ligleri yayındaki sitenin veritabanına (Supabase) gönderir.

Veri burada (Yahoo girişin ve nba_api ile) hesaplanır; bulut sadece okur. Böylece Yahoo bilgileri
buluta hiç çıkmaz ve stats.nba.com'un bulut sunucularını engellemesi sorun olmaz.
Sadece içeriği değişen kayıtlar gönderilir. Oyuncu tablosu ve geçmiş liglerden bağımsızdır, bir kez
PUBLISH_SHARED_ID altında gönderilir; her lig için sadece kadro, lig adı ve eşleşmeler gönderilir.
Ortak kayıtlarda ayrıca oyuncu tablosundaki herkesin son maçları ("game_logs") gönderilir.

.env:  PUBLISH_DATABASE_URL=<Supabase bağlantı adresi>   PUBLISH_LEAGUE_ID=37808,12345
Elle:  python -m app.publish        (ilk kurulumda: python -m app.publish --migrate)
"""
import logging
import threading
import time
from datetime import datetime, timezone

from sqlalchemy import create_engine

from app.config import (
    HEARTBEAT_SECONDS,
    LEAGUE_MISSING_LIMIT,
    LEAGUE_MISSING_SKIP_SECONDS,
    PUBLISH_HISTORY_DAYS,
    PUBLISH_SHARED_ID,
    REQUEST_ACTIVE_DAYS,
    REQUEST_BATCH,
    REQUEST_POLL_SECONDS,
    PUBLISH_HISTORY_EVERY_SECONDS,
    PUBLISH_INJURY_DAYS,
    PUBLISH_INTERVAL_SECONDS,
    PUBLISH_START_DELAY_SECONDS,
    ROSTER_SLOTS_CACHE_SECONDS,
    get_env,
)
from app.db import published, queries, refreshes
from app.db import requests as lreq
from app.db import session as db
from app.services import game_logs, leagues, matchups, notify, roster_slots, rosters as roster_service, schedule, trades
from app.services.players import build_player_table, to_records
from app.services.rosters import load_rosters
from app.services.season import current_season
from app.sources import yahoo_web

log = logging.getLogger("fantazi.publish")
_engine = {"obj": None, "url": None}
_state = {"history_at": 0.0, "last": None}
_slots_at = {}  # league_id -> kadro yerlerinin son okunduğu an
PAST_WEEKS_PER_RUN = 3  # bir gönderim turunda lig başına en fazla çekilecek geçmiş hafta
_missing = {"count": {}, "skip_until": {}}  # Yahoo'da bulunamayan (404) ligler: art arda sayı, atlanma süresi
LIVE_SOURCES = ("yahoo_api", "yahoo_web")  # diğer kaynaklar (dosya, veritabanı) eski veridir
_run_lock = threading.Lock()  # tam gönderim ve istek işleme aynı anda çalışmaz


def target_url():
    return db.normalize_url(get_env("PUBLISH_DATABASE_URL"))


def target_leagues():
    """PUBLISH_LEAGUE_ID: virgülle ayrılmış lig ID'leri (ör. 37808,12345). Sıra korunur, tekrarlar atılır."""
    ids = [x.strip() for x in (get_env("PUBLISH_LEAGUE_ID") or "").split(",")]
    return list(dict.fromkeys(x for x in ids if x.isdigit()))


def featured_leagues():
    """PUBLISH_FEATURED_LEAGUE_ID: sitenin başlangıç sayfasında ve menüsünde herkese gösterilecek ligler
    (virgülle; PUBLISH_LEAGUE_ID'de de olmalı). Boşsa hiçbir lig öne çıkarılmaz."""
    ids = [x.strip() for x in (get_env("PUBLISH_FEATURED_LEAGUE_ID") or "").split(",")]
    return {x for x in ids if x.isdigit()}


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
    table = None
    try:
        table = build_player_table()
        payloads["players"] = to_records(table.drop(columns=["NORM", "SHORT"]))
    except Exception as e:
        errors["players"] = str(e)
    if table is not None:
        try:  # oyuncu tablosundaki herkesin son maçları (Oyuncular sekmesi ve takas oylaması)
            payloads["game_logs"] = game_logs.recent_games(game_logs.season_box_scores(), table["PLAYER_ID"])
        except Exception as e:
            errors["game_logs"] = str(e)
        try:  # oyuncu penceresi için tüm sezon (ayrı kayıt: Oyuncular sekmesi küçük kaydı indirir)
            payloads["season_games"] = game_logs.season_games(game_logs.season_box_scores(), table["PLAYER_ID"])
        except Exception as e:
            errors["season_games"] = str(e)
    try:  # maç takvimi (ertelenen maçlar dışında değişmez)
        payloads["schedule"] = schedule.season_schedule()
    except Exception as e:
        errors["schedule"] = str(e)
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


def build_payloads(league_id, existing_keys=(), featured=False):
    """Bir ligin kayıtları {key: data} ve bölüm hataları {bölüm: hata}.
    featured: sitede başlangıç sayfasında/menüde herkese gösterilir (PUBLISH_FEATURED_LEAGUE_ID)."""
    payloads, errors = {}, {}

    try:
        rosters, source = load_rosters(league_id)
        payloads["rosters"] = {"rosters": rosters, "source": source}
    except Exception as e:
        errors["rosters"] = str(e)


    # Kadro yerleri nadiren değişir: yayında yoksa ya da ROSTER_SLOTS_CACHE_SECONDS geçtiyse okunur.
    # Okunamazsa yayındaki eski kayıt kalır; hata sayılmaz (lig kontrolünü tetiklemesin), arayüz varsayılana düşer.
    if "roster_slots" not in existing_keys or time.time() - _slots_at.get(league_id, 0) >= ROSTER_SLOTS_CACHE_SECONDS:
        try:
            slots = roster_slots.fetch(league_id)
            if slots:
                payloads["roster_slots"] = slots
                _slots_at[league_id] = time.time()
        except Exception as e:
            print(f"⚠️  Lig {league_id} kadro yerleri okunamadı: {e}")

    try:  # takas karnesi (yerel veritabanındaki günlük kadro kayıtlarından); hata lig kontrolünü tetiklemesin
        found = trades.find_trades(league_id)
        if found or "trades" in existing_keys:
            payloads["trades"] = found
    except Exception as e:
        print(f"⚠️  Lig {league_id} takasları okunamadı: {e}")

    try:
        payloads["league"] = {"name": _league_name(league_id), "featured": featured}
    except Exception as e:
        errors["league"] = str(e)
        if "league" not in existing_keys:
            payloads["league"] = {"name": None, "featured": featured}

    try:
        current = matchups.get_matchups(league_id, "")
        payloads["matchups:current"] = current
        week = _week_number(current)
        if week:
            payloads[f"matchups:week:{week}"] = current
            # Geçmiş haftalar: hafta bittikten sonra eşleşme sayfasından bir kez kesin sonuçla çekilir
            # ("matchups:final:N" işareti) ve bir daha çekilmez. Hafta sürerken gönderilen "matchups:week:N" hafta
            # bitmeden önceki son durumdu (son günün maçları eksik); işaret yoksa üzerine yazılır.
            # Yahoo'yu yormamak için turda lig başına en fazla PAST_WEEKS_PER_RUN hafta; biri okunamazsa (Yahoo
            # kısıtlıyor olabilir) o lig için bu turda durulur, kalanlar sonraki turlarda tamamlanır.
            missing = [w for w in range(1, week) if final_key(w) not in existing_keys]
            for w in missing[:PAST_WEEKS_PER_RUN]:
                try:
                    payloads[f"matchups:week:{w}"] = matchups.get_matchups(league_id, str(w))
                    payloads[final_key(w)] = {"week": w}
                except Exception as e:
                    print(f"⚠️  Lig {league_id} {w}. hafta eşleşmeleri okunamadı, kalan geçmiş haftalar sonraki tura: {e}")
                    errors["matchups"] = f"{w}. hafta: {e}"
                    break
    except Exception as e:
        errors["matchups"] = str(e)
    return payloads, errors


def final_key(week):
    """Geçmiş haftanın kesin sonucunun gönderildiğini gösteren kayıt."""
    return f"matchups:final:{week}"


def _is_live(payloads):
    """Kadrolar gerçekten Yahoo'dan mı okundu (yedek kaynaktan değil)?"""
    return (payloads.get("rosters") or {}).get("source") in LIVE_SOURCES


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


def _mark_refreshed(engine, league_id):
    try:
        refreshes.mark_refreshed(engine, league_id)
    except Exception as e:  # tablo yoksa (migration yapılmamış) gönderim yine de sürer
        print(f"⚠️  Lig {league_id} güncelleme zamanı yazılamadı (python -m app.publish --migrate?): {e}")


NOT_FOUND_ERROR = "Lig Yahoo'da bulunamadı: ID yanlış, lig bu sezona ait değil ya da artık görülemiyor."


def _check_missing(engine, league_id, requested):
    """Hata veren lig Yahoo'da hâlâ var mı bakar. Art arda LEAGUE_MISSING_LIMIT gönderimde bulunamazsa (404):
    ziyaretçinin açtığı lig yayından kalkar ve isteği 'error' olur; PUBLISH_LEAGUE_ID'deki lig bir gün atlanır.
    Tek seferlik 404'ler (Yahoo'nun geçici hatası) bir şey değiştirmez."""
    try:
        exists = yahoo_web.league_exists(league_id)
    except Exception as e:  # giriş/ağ hatası: ligin durumu bilinmiyor, sayaç değişmez
        print(f"⚠️  Lig {league_id} Yahoo'da kontrol edilemedi: {e}")
        return
    if exists:
        _missing["count"].pop(league_id, None)
        return
    n = _missing["count"][league_id] = _missing["count"].get(league_id, 0) + 1
    if n < LEAGUE_MISSING_LIMIT:
        print(f"⚠️  Lig {league_id} Yahoo'da bulunamadı ({n}/{LEAGUE_MISSING_LIMIT}), sonraki gönderimde tekrar bakılacak.")
        return
    _missing["count"].pop(league_id, None)
    if requested:
        published.delete_league(engine, league_id)
        refreshes.delete(engine, league_id)
        lreq.set_status(engine, league_id, lreq.ERROR, NOT_FOUND_ERROR)
        print(f"🗑️  Lig {league_id} Yahoo'da bulunamadığı için yayından kaldırıldı (ziyaretçi isteğiydi).")
    else:
        _missing["skip_until"][league_id] = time.time() + LEAGUE_MISSING_SKIP_SECONDS
        print(f"⚠️  Lig {league_id} Yahoo'da bulunamadı, 24 saat denenmeyecek. ID'yi kontrol et ya da"
              f" .env'deki PUBLISH_LEAGUE_ID'den çıkar (yayından silmek için: python -m app.publish --remove {league_id}).")


def _skipped(league_id):
    until = _missing["skip_until"].get(league_id)
    if until and time.time() >= until:
        _missing["skip_until"].pop(league_id, None)
        return False
    return bool(until)


def publish(include_history=None):
    with _run_lock:
        return _publish(include_history)


def _publish(include_history):
    """Ortak veriyi, PUBLISH_LEAGUE_ID'deki her ligi ve son REQUEST_ACTIVE_DAYS günde ziyaretçilerin açtığı ligleri gönderir.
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

    own, featured = target_leagues(), featured_leagues()
    try:
        requested = [lid for lid in lreq.active(engine, REQUEST_ACTIVE_DAYS) if lid not in own]
    except Exception as e:  # tablo yoksa (migration yapılmamış)
        print(f"⚠️  Lig istekleri okunamadı (python -m app.publish --migrate?): {e}")
        requested = []
    for league_id in own + requested:
        if _skipped(league_id):
            continue
        try:
            payloads, errs = build_payloads(league_id, set(published.hashes(engine, league_id)),
                                            featured=league_id in featured)
            sent[league_id] = _write(engine, league_id, payloads)
            if _is_live(payloads):
                _mark_refreshed(engine, league_id)
        except Exception as e:
            sent[league_id], errs = [], {"yayın": str(e)}
        if errs:
            errors[league_id] = errs
            _check_missing(engine, league_id, requested=league_id not in own)
        else:
            _missing["count"].pop(league_id, None)

    result = {"sent": sent, "errors": errors}
    _state["last"] = result
    return result


def remove_league(league_id):
    """Ligi yayından kaldırır (tüm kayıtları ve ziyaretçi isteği silinir). Silinen yayın kaydı sayısı."""
    engine = _target_engine()
    lreq.delete(engine, league_id)
    refreshes.delete(engine, league_id)
    return published.delete_league(engine, league_id)


PRIVATE_ERROR = "Lig açılamadı: lig bulunamadı ya da özel (private). Sadece herkese açık ligler açılabilir."


def process_requests(limit=REQUEST_BATCH):
    """Ziyaretçilerin sitede ID ile açtığı ligleri işler: Yahoo girişiyle görülebiliyorsa (herkese açık lig)
    yayına gönderir ve 'ready', göremiyorsa 'error' yazar. Yahoo oturumu kapalıysa istekler sırada kalır.
    Dönen liste: [(league_id, durum)]."""
    with _run_lock:
        engine = _target_engine()
        done = []
        for league_id in lreq.pending(engine, limit):
            try:
                roster_service.forget(league_id)
                rosters, source = load_rosters(league_id)
            except yahoo_web.LoginRequired as e:
                print(f"⚠️  Lig isteği {league_id} bekliyor, Yahoo girişi gerekli: {e}")
                break
            except Exception as e:
                print(f"⚠️  Lig isteği {league_id} açılamadı: {e}")
                rosters = source = None
            # Yedek kaynaktan (eski veritabanı kaydı) gelen kadro ligin Yahoo'da açıldığını göstermez
            if not rosters or source not in LIVE_SOURCES:
                lreq.set_status(engine, league_id, lreq.ERROR, PRIVATE_ERROR)
                done.append((league_id, lreq.ERROR))
                continue
            try:
                payloads, errs = build_payloads(league_id, set(published.hashes(engine, league_id)), featured=False)
                _write(engine, league_id, payloads)
                if errs:
                    print(f"⚠️  Lig {league_id} kısmen gönderildi: {errs}")
                lreq.set_status(engine, league_id, lreq.READY)
                done.append((league_id, lreq.READY))
            except Exception as e:
                print(f"⚠️  Lig isteği {league_id} gönderilemedi: {e}")
                lreq.set_status(engine, league_id, lreq.ERROR, f"Lig gönderilemedi: {e}")
                done.append((league_id, lreq.ERROR))
        return done


REFRESH_ERROR = "Yahoo'dan yeni veri alınamadı, son veri gösteriliyor. Biraz sonra tekrar dene."
REFRESH_PARTIAL = "Kadrolar güncellendi ama eşleşmeler alınamadı."


def process_refreshes(limit=REQUEST_BATCH):
    """Sitedeki "Güncelle" isteklerini işler: ligin kadro ve eşleşmeleri önbellek atlanarak Yahoo'dan okunur.
    Yahoo okunamazsa yayındaki veri değişmez, istek 'error' olur (ayrıntı sadece konsola yazılır).
    Dönen liste: [(league_id, başarılı_mı)]."""
    with _run_lock:
        engine = _target_engine()
        done = []
        for league_id in refreshes.pending(engine, limit):
            ok, message = False, REFRESH_ERROR
            try:
                roster_service.forget(league_id)
                matchups.forget(league_id)
                payloads, errs = build_payloads(league_id, set(published.hashes(engine, league_id)),
                                                featured=league_id in featured_leagues())
                if _is_live(payloads):
                    _write(engine, league_id, payloads)
                    ok, message = True, REFRESH_PARTIAL if "matchups" in errs else None
                else:
                    errs.setdefault("rosters", "Yahoo okunamadı (oturum kapanmış olabilir: python -m app.sources.yahoo_bot --login)")
                if errs:
                    print(f"⚠️  Lig {league_id} güncellemesinde hata: {errs}")
            except Exception as e:
                print(f"⚠️  Lig {league_id} güncellenemedi: {e}")
            refreshes.finish(engine, league_id, ok, message)
            done.append((league_id, ok))
        return done


def last_result():
    return _state["last"]


class PublishScheduler:
    """Panel açıkken arka planda düzenli olarak yayına gönderir (PUBLISH_* ayarlıysa)."""

    def __init__(self, interval=PUBLISH_INTERVAL_SECONDS, delay=PUBLISH_START_DELAY_SECONDS, poll=REQUEST_POLL_SECONDS):
        self.interval, self.delay, self.poll = interval, delay, poll
        self._stop = threading.Event()
        self._thread = None

    def start(self):
        if not enabled() or self._thread:
            return
        self._thread = threading.Thread(target=self._run, name="publish", daemon=True)
        self._thread.start()
        # Ayrı iş parçacığı: uzun süren gönderim sırasında da "açık" görünsün
        threading.Thread(target=self._beat, name="publish-heartbeat", daemon=True).start()

    def stop(self):
        self._stop.set()

    def _beat(self):
        while not self._stop.is_set():
            try:
                refreshes.beat(_target_engine())
            except Exception as e:
                print(f"⚠️  Yayıncı durumu yazılamadı: {e}")
            if self._stop.wait(HEARTBEAT_SECONDS):
                return

    def _run(self):
        if self._stop.wait(self.delay):
            return
        next_full = 0.0
        while not self._stop.is_set():
            if time.time() >= next_full:
                next_full = time.time() + self.interval
                try:
                    res = publish()
                    n = sum(len(keys) for keys in res["sent"].values())
                    print(f"📤 Yayın: {n} kayıt gönderildi ({len(res['sent']) - 1} lig)"
                          + (f", hatalar: {res['errors']}" if res["errors"] else ""))
                except Exception as e:
                    print(f"⚠️  Yayına gönderilemedi: {e}")
                if notify.enabled():
                    try:
                        notify.check_injuries(_target_engine())
                    except Exception as e:
                        print(f"⚠️  Sakatlık bildirimleri kontrol edilemedi: {e}")
            if notify.enabled():
                try:
                    n = notify.run(_target_engine())
                    if n:
                        print(f"🔔 Telegram: {n} bildirim gönderildi")
                except Exception as e:
                    print(f"⚠️  Telegram bildirimleri işlenemedi: {e}")
            # Ziyaretçilerin açtığı ligler beklemesin: kuyruğa sık bakılır (tek küçük sorgu)
            try:
                for league_id, status in process_requests():
                    print(f"📥 Lig isteği {league_id}: {'yayında' if status == lreq.READY else 'açılamadı'}")
            except Exception as e:
                print(f"⚠️  Lig istekleri işlenemedi: {e}")
            try:
                for league_id, ok in process_refreshes():
                    print(f"🔄 Lig {league_id}: {'güncellendi' if ok else 'güncellenemedi'} (siteden istendi)")
            except Exception as e:
                print(f"⚠️  Güncelleme istekleri işlenemedi: {e}")
            if self._stop.wait(self.poll):
                return
