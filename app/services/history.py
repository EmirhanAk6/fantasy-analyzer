"""Günlük kayıt: oyuncu istatistikleri, sakatlıklar, lig/takım/kadro ve eşleşmeler veritabanına yazılır.

Aynı gün birden fazla çalışırsa o günün kaydı güncellenir. Her bölüm ayrı işlemdir:
biri hata verirse (ör. Yahoo oturumu kapalı) diğerleri yine kaydedilir.
"""
import logging
import threading
from datetime import date

from sqlalchemy import select

from app.config import SNAPSHOT_INTERVAL_SECONDS, SNAPSHOT_START_DELAY_SECONDS
from app.db import session as db
from app.db.models import FantasyTeam, InjuryReport, League, Matchup, Player, PlayerDailyStat, TeamSnapshot
from app.db.upsert import upsert
from app.services import leagues, matchups
from app.services.players import attach_owners, build_player_table, to_records
from app.services.rosters import LIVE_SOURCES, default_league_id, load_rosters
from app.services.season import current_season
from app.services.teams import team_summaries

log = logging.getLogger("fantazi.history")
_last_run = {"time": None, "result": None}


def yahoo_team_id(info, name):
    """Web: team_id=4, API: team_key='466.l.123.t.4' -> '4'. Yoksa takım adı."""
    if info.get("team_id") is not None:
        return str(info["team_id"])
    key = info.get("team_key")
    if key:
        return key.split(".t.")[-1]
    return name


def _save_players(df, today):
    rows = to_records(df.drop(columns=["NORM", "SHORT"], errors="ignore"))
    season = current_season()

    def raw(r, col):
        """Geçmişe bu sezonun ham değeri yazılır (beklenen ortalama harmanlanmışsa <SÜTUN>_RAW)."""
        v = r.get(f"{col}_RAW")
        return r.get(col) if v is None else v

    with db.session_scope() as s:
        upsert(s, Player, [
            {"id": int(r["PLAYER_ID"]), "name": r["PLAYER_NAME"], "team_abbreviation": r.get("TEAM_ABBREVIATION")}
            for r in rows
        ], ["id"])
        upsert(s, PlayerDailyStat, [
            {
                "player_id": int(r["PLAYER_ID"]), "stat_date": today, "season": season,
                "gp": r.get("GP"), "min": raw(r, "MIN"), "pts": raw(r, "PTS"), "reb": raw(r, "REB"),
                "ast": raw(r, "AST"), "stl": raw(r, "STL"), "blk": raw(r, "BLK"), "fg3m": raw(r, "FG3M"),
                "fg_pct": raw(r, "FG_PCT"), "ft_pct": raw(r, "FT_PCT"), "tov": raw(r, "TOV"),
                "total_z": r.get("TOTAL_Z"), "total_z_l15": r.get("TOTAL_Z_L15"), "gp_ros": r.get("GP_ROS"),
                "data": r,
            }
            for r in rows
        ], ["player_id", "stat_date"])
        injured = [r for r in rows if r.get("INJ_STATUS")]
        upsert(s, InjuryReport, [
            {
                "player_name": r["PLAYER_NAME"], "player_id": int(r["PLAYER_ID"]), "report_date": today,
                "status": r["INJ_STATUS"][:64], "injury_type": (r.get("INJ_TYPE") or "")[:100] or None,
                "return_date": (r.get("INJ_RETURN") or "")[:32] or None, "note": (r.get("INJ_NOTE") or "")[:500] or None,
            }
            for r in injured
        ], ["player_name", "report_date"])
    return {"players": len(rows), "injuries": len(injured)}


def _save_league(league_id, league_info, df, today):
    rosters, source = load_rosters(league_id)
    if source not in LIVE_SOURCES:  # yedek kaynak eski olabilir: bugünün kadrosu diye yazılmaz
        return {"teams": 0, "skipped": f"kadrolar Yahoo'dan okunamadı (yedek kaynak: {source})"}
    owned, _ = attach_owners(df.copy(), rosters)
    totals = {row["TEAM"]: row for row in team_summaries(owned, rosters)}
    with db.session_scope() as s:
        upsert(s, League, [{
            "id": league_id,
            "name": league_info.get("name"),
            "my_team_id": league_info.get("my_team_id"),
            "my_team_name": league_info.get("my_team_name"),
        }], ["id"])
        upsert(s, FantasyTeam, [
            {"league_id": league_id, "yahoo_team_id": yahoo_team_id(info, name), "name": name, "manager": info.get("manager")}
            for name, info in rosters.items()
        ], ["league_id", "yahoo_team_id"])
        ids = dict(s.execute(
            select(FantasyTeam.yahoo_team_id, FantasyTeam.id).where(FantasyTeam.league_id == league_id)
        ).all())
        upsert(s, TeamSnapshot, [
            {
                "team_id": ids[yahoo_team_id(info, name)], "snapshot_date": today,
                "rank": info.get("rank"), "record": info.get("record"),
                "players": info.get("players", []), "totals": totals.get(name),
            }
            for name, info in rosters.items()
        ], ["team_id", "snapshot_date"])
    return {"teams": len(rosters), "source": source}


def _save_matchups(league_id):
    data = matchups.get_matchups(league_id, "")
    rows = []
    for m in data.get("matchups", []):
        week = m.get("week") or data.get("week")
        if not week or not str(week).isdigit() or len(m.get("teams", [])) != 2:
            continue
        a, b = sorted(str(t.get("team_key")) for t in m["teams"])
        rows.append({"league_id": league_id, "week": int(week), "team_a_key": a, "team_b_key": b,
                     "status": m.get("status"), "data": m})
    with db.session_scope() as s:
        upsert(s, Matchup, rows, ["league_id", "week", "team_a_key", "team_b_key"])
    return {"matchups": len(rows), "week": data.get("week")}


def record_snapshot(league_ids=None):
    """Bugünün kaydını alır. Dönen sözlük her bölümün sonucunu veya hatasını içerir."""
    if not db.enabled():
        raise RuntimeError("Veritabanı ayarlı değil (.env içinde DATABASE_URL yok).")
    today = date.today()
    result = {"date": today.isoformat(), "errors": {}}

    try:
        df = build_player_table()
        result.update(_save_players(df, today))
    except Exception as e:
        result["errors"]["players"] = str(e)
        df = None

    # Hangi ligler: verilenler, yoksa hesaptaki tüm ligler + varsayılan lig
    infos = {}
    try:
        infos = {lg["id"]: lg for lg in leagues.my_leagues()}
    except Exception as e:
        result["errors"]["leagues"] = str(e)
    ids = list(league_ids or [])
    if not ids:
        ids = list(infos)
        default = default_league_id()
        if default and default not in ids:
            ids.append(default)

    result["leagues"] = {}
    for lid in ids:
        out = {}
        if df is not None:
            try:
                out.update(_save_league(lid, infos.get(lid, {}), df, today))
            except Exception as e:
                out["error"] = str(e)
        try:
            # Lig satırı yoksa eşleşme yazılamaz (foreign key)
            with db.session_scope() as s:
                if s.get(League, lid) is None:
                    upsert(s, League, [{"id": lid, "name": infos.get(lid, {}).get("name")}], ["id"])
            out.update(_save_matchups(lid))
        except Exception as e:
            out["matchups_error"] = str(e)
        result["leagues"][lid] = out

    _last_run.update(time=today.isoformat(), result=result)
    return result


def last_run():
    return _last_run["result"]


class SnapshotScheduler:
    """Sunucu açıkken arka planda düzenli kayıt alır (veritabanı ayarlıysa)."""

    def __init__(self, interval=SNAPSHOT_INTERVAL_SECONDS, delay=SNAPSHOT_START_DELAY_SECONDS):
        self.interval, self.delay = interval, delay
        self._stop = threading.Event()
        self._thread = None

    def start(self):
        if not db.enabled() or self._thread:
            return
        self._thread = threading.Thread(target=self._run, name="snapshot", daemon=True)
        self._thread.start()

    def stop(self):
        self._stop.set()

    def _run(self):
        if self._stop.wait(self.delay):
            return
        while not self._stop.is_set():
            try:
                res = record_snapshot()
                log.info("Kayıt alındı: %s", {k: v for k, v in res.items() if k != "leagues"})
            except Exception as e:
                log.warning("Kayıt alınamadı: %s", e)
            if self._stop.wait(self.interval):
                return
