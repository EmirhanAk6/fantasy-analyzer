"""Veritabanından okuma sorguları (geçmiş uçları ve kadro yedeği için)."""
from datetime import date, timedelta

from sqlalchemy import func, select

from app.db.models import FantasyTeam, InjuryReport, Matchup, Player, PlayerDailyStat, TeamSnapshot
from app.db.session import session_scope

HISTORY_FIELDS = {
    "GP": "gp", "MIN": "min", "PTS": "pts", "REB": "reb", "AST": "ast", "STL": "stl", "BLK": "blk",
    "FG3M": "fg3m", "FG_PCT": "fg_pct", "FT_PCT": "ft_pct", "TOV": "tov",
    "TOTAL_Z": "total_z", "TOTAL_Z_L15": "total_z_l15", "GP_ROS": "gp_ros",
}


def _since(days):
    return date.today() - timedelta(days=days)


def last_snapshot_date():
    with session_scope() as s:
        return s.scalar(select(func.max(PlayerDailyStat.stat_date)))


def player_history(player_id, days):
    """(oyuncu adı, [{date, GP, PTS, ..., TOTAL_Z}]) ya da oyuncu yoksa (None, [])."""
    with session_scope() as s:
        player = s.get(Player, player_id)
        if player is None:
            return None, []
        rows = s.scalars(
            select(PlayerDailyStat)
            .where(PlayerDailyStat.player_id == player_id, PlayerDailyStat.stat_date >= _since(days))
            .order_by(PlayerDailyStat.stat_date)
        ).all()
        items = [{"date": r.stat_date.isoformat(), **{k: getattr(r, col) for k, col in HISTORY_FIELDS.items()}} for r in rows]
        return player.name, items


def player_injuries(player_id, days):
    with session_scope() as s:
        rows = s.scalars(
            select(InjuryReport)
            .where(InjuryReport.player_id == player_id, InjuryReport.report_date >= _since(days))
            .order_by(InjuryReport.report_date)
        ).all()
        return [
            {"date": r.report_date.isoformat(), "status": r.status, "type": r.injury_type,
             "return_date": r.return_date, "note": r.note}
            for r in rows
        ]


def injury_out_days(since):
    """{oyuncu adı: since'ten bu yana raporda 'Out' görünen gün sayısı}."""
    with session_scope() as s:
        rows = s.execute(
            select(InjuryReport.player_name, func.count(InjuryReport.id))
            .where(InjuryReport.report_date >= since, func.lower(InjuryReport.status).like("out%"))
            .group_by(InjuryReport.player_name)
        ).all()
        return {name: int(n) for name, n in rows}


def league_history(league_id, days):
    """Takımların günlük sıralama, kayıt ve toplam Z-skoru."""
    with session_scope() as s:
        rows = s.execute(
            select(TeamSnapshot, FantasyTeam)
            .join(FantasyTeam, TeamSnapshot.team_id == FantasyTeam.id)
            .where(FantasyTeam.league_id == league_id, TeamSnapshot.snapshot_date >= _since(days))
            .order_by(TeamSnapshot.snapshot_date, TeamSnapshot.rank)
        ).all()
        return [
            {"date": snap.snapshot_date.isoformat(), "team": team.name, "team_id": team.yahoo_team_id,
             "rank": snap.rank, "record": snap.record, "players": len(snap.players or []),
             "TOTAL_Z": (snap.totals or {}).get("TOTAL_Z")}
            for snap, team in rows
        ]


def matchup_history(league_id):
    """Kayıtlı tüm haftaların eşleşmeleri: [{week, matchups: [...]}] (yeniden eskiye)."""
    with session_scope() as s:
        rows = s.scalars(select(Matchup).where(Matchup.league_id == league_id).order_by(Matchup.week.desc(), Matchup.id)).all()
        weeks = {}
        for r in rows:
            weeks.setdefault(r.week, []).append(r.data)
        return [{"week": str(w), "matchups": ms} for w, ms in weeks.items()]


def latest_rosters(league_id):
    """En son kaydedilen kadrolar, load_rosters biçiminde. Kayıt yoksa None."""
    with session_scope() as s:
        last = s.scalar(
            select(func.max(TeamSnapshot.snapshot_date))
            .join(FantasyTeam, TeamSnapshot.team_id == FantasyTeam.id)
            .where(FantasyTeam.league_id == league_id)
        )
        if last is None:
            return None
        rows = s.execute(
            select(TeamSnapshot, FantasyTeam)
            .join(FantasyTeam, TeamSnapshot.team_id == FantasyTeam.id)
            .where(FantasyTeam.league_id == league_id, TeamSnapshot.snapshot_date == last)
        ).all()
        return {
            team.name: {"team_id": team.yahoo_team_id, "rank": snap.rank, "record": snap.record,
                        "manager": team.manager, "players": list(snap.players or [])}
            for snap, team in rows
        }


def all_player_history(days):
    """Tüm oyuncuların geçmişi (yayın için): {player_id: {name, items}}."""
    with session_scope() as s:
        names = dict(s.execute(select(Player.id, Player.name)).all())
        rows = s.scalars(
            select(PlayerDailyStat).where(PlayerDailyStat.stat_date >= _since(days)).order_by(PlayerDailyStat.stat_date)
        ).all()
        out = {}
        for r in rows:
            entry = out.setdefault(str(r.player_id), {"name": names.get(r.player_id, ""), "items": []})
            entry["items"].append({"date": r.stat_date.isoformat(), **{k: getattr(r, col) for k, col in HISTORY_FIELDS.items()}})
        return out


def all_player_injuries(days):
    """Tüm oyuncuların sakatlık kayıtları (yayın için): {player_id: [...]}."""
    with session_scope() as s:
        rows = s.scalars(
            select(InjuryReport)
            .where(InjuryReport.player_id.is_not(None), InjuryReport.report_date >= _since(days))
            .order_by(InjuryReport.report_date)
        ).all()
        out = {}
        for r in rows:
            out.setdefault(str(r.player_id), []).append(
                {"date": r.report_date.isoformat(), "status": r.status, "type": r.injury_type,
                 "return_date": r.return_date, "note": r.note})
        return out
