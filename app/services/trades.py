"""Takas karnesi: gerçekleşen takaslar ve oyuncuların takastan sonraki toplam istatistikleri.

Takaslar günlük kadro kayıtlarından (team_snapshots) bulunur: art arda iki kayıt arasında A'dan B'ye ve B'den A'ya en az birer
oyuncu geçtiyse takastır. Kayıt başlamadan önceki takaslar, aynı gün başka takıma/serbeste giden oyuncular ve üç takımlı
takasların tek yönlü kısımları görünmez. Tarih, takasın ilk göründüğü kayıt günüdür.
Yayıncı bulunan takasları lig başına `trades` kaydı olarak gönderir; istatistikler sitede `season_games` kaydından hesaplanır.
"""
from collections import defaultdict
from datetime import date

from sqlalchemy import select

from app.config import PUBLISH_SHARED_ID
from app.db import session as db
from app.db.models import FantasyTeam, TeamSnapshot
from app.services import game_logs, public
from app.services.names import norm, short_key
from app.services.players import build_player_table
from app.services.season import current_season

SUM_COLS = ["PTS", "REB", "AST", "STL", "BLK", "FG3M", "FGM", "FGA", "FTM", "FTA", "TOV"]


def detect(days):
    """days: [(tarih, {takım no: [oyuncu adları]})] eskiden yeniye → [(tarih, a, b, a'nın verdikleri, b'nin verdikleri)]."""
    out = []
    for (_, prev), (day, cur) in zip(days, days[1:]):
        owner = {norm(p): t for t, players in prev.items() for p in players}
        moves = defaultdict(list)  # (nereden, nereye) -> adlar
        for team, players in cur.items():
            for p in players:
                old = owner.get(norm(p))
                if old is not None and old != team:
                    moves[(old, team)].append(p)
        for (a, b), gives in sorted(moves.items()):
            if a < b and moves.get((b, a)):
                out.append((day, a, b, sorted(gives), sorted(moves[(b, a)])))
    return out


def _season_start():
    return date(int(current_season()[:4]), 10, 1)


def find_trades(league_id):
    """Bu sezonun takasları, yeniden eskiye (yerel veritabanından). Veritabanı yoksa boş liste."""
    if not db.enabled():
        return []
    with db.session_scope() as s:
        rows = s.execute(
            select(TeamSnapshot.snapshot_date, FantasyTeam.yahoo_team_id, FantasyTeam.name, TeamSnapshot.players)
            .join(FantasyTeam, FantasyTeam.id == TeamSnapshot.team_id)
            .where(FantasyTeam.league_id == league_id, TeamSnapshot.snapshot_date >= _season_start())
            .order_by(TeamSnapshot.snapshot_date)
        ).all()
    by_day, names = defaultdict(dict), {}
    for day, tid, name, players in rows:
        by_day[day][tid] = players or []
        names[tid] = name
    found = detect(sorted(by_day.items()))
    if not found:
        return []
    table = build_player_table()
    ids = dict(zip(table["SHORT"], table["PLAYER_ID"])) | dict(zip(table["NORM"], table["PLAYER_ID"]))

    def side(team, players):
        out = []
        for p in players:
            n = norm(p)
            pid = ids.get(n, ids.get(short_key(n)))
            out.append({"id": None if pid is None else int(pid), "name": p})
        return {"team_key": team, "team_name": names[team], "gives": out}

    return [{"date": day.isoformat(), "a": side(a, ga), "b": side(b, gb)} for day, a, b, ga, gb in reversed(found)]


def totals_since(games, since):
    """Oyuncunun `since` gününden itibaren oynadığı maç sayısı, takımının maç sayısı ve toplamları."""
    rows = [g for g in games if g["date"] >= since]
    played = [g for g in rows if not g.get("dnp")]
    return {"gp": len(played), "team_games": len(rows),
            "totals": {c: sum(g.get(c) or 0 for g in played) for c in SUM_COLS}}


def report(league_id):
    """Takaslar + her oyuncunun takastan sonraki toplamları."""
    if public.enabled():
        trades = public.get("trades", league_id, required=False) or []
        season = public.get("season_games", PUBLISH_SHARED_ID, required=False) if trades else None
        games_of = (lambda pid: game_logs.expand_season(season, pid)) if season else (lambda pid: [])
    else:
        trades = find_trades(league_id)
        box = game_logs.season_box_scores() if trades else None
        wanted = {p["id"] for t in trades for k in ("a", "b") for p in t[k]["gives"] if p["id"] is not None}
        logs = game_logs.season_games(box, wanted) if trades else None
        games_of = lambda pid: game_logs.expand_season(logs, pid)

    def with_stats(side, since):
        return {**side, "gives": [{**p, **totals_since(games_of(p["id"]) if p["id"] is not None else [], since)} for p in side["gives"]]}

    return [{"date": t["date"], "a": with_stats(t["a"], t["date"]), "b": with_stats(t["b"], t["date"])} for t in trades]
