"""Oyuncuların maç maç istatistikleri (kutu skorlar, stats.nba.com).

Bu sezonun maç kayıtları hem oynama oranı (availability) hem de takas oylaması ekranı için kullanılır;
tek çağrı, GAME_LOG_CACHE_SECONDS önbellek. Yayın modunda veri yayından okunur (public.player_games).
"""
import threading

import pandas as pd

from app.config import GAME_LOG_CACHE_SECONDS, GAME_LOG_LIMIT, GAME_LOG_SEASON_LIMIT
from app.services import public
from app.services.cache import TTLCache
from app.services.names import norm, short_key
from app.services.season import current_season
from app.sources import nba_stats

STAT_COLS = ["PTS", "REB", "AST", "STL", "BLK", "FG3M", "FGM", "FGA", "FTM", "FTA", "TOV"]

_cache = TTLCache(GAME_LOG_CACHE_SECONDS)
_lock = threading.Lock()


def season_box_scores(season=None):
    """Sezonun tüm kutu skorları (DataFrame, önbellekli). Hata olursa exception fırlatır."""
    season = season or current_season()
    cached = _cache.get(season)
    if cached is not None:
        return cached
    with _lock:
        cached = _cache.get(season)
        if cached is not None:
            return cached
        return _cache.set(nba_stats.player_box_scores(season), season)


def _opponent(matchup, team):
    """'ATL @ BOS' → ('BOS', False), 'ATL vs. BOS' → ('BOS', True)."""
    m = str(matchup or "")
    if " @ " in m:
        return m.split(" @ ", 1)[1].strip(), False
    for sep in (" vs. ", " vs "):
        if sep in m:
            return m.split(sep, 1)[1].strip(), True
    return "", True


def _num(v):
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    return None if pd.isna(f) else (int(f) if f.is_integer() else round(f, 1))


def team_games(box):
    """Takımların oynadığı maçlar (kutu skorlardaki takım arkadaşlarının satırlarından): TEAM_ID, GAME_ID, _D, MATCHUP, WL."""
    if box is None or box.empty:
        return pd.DataFrame(columns=["TEAM_ID", "GAME_ID", "_D", "MATCHUP", "WL", "TEAM_ABBREVIATION"])
    df = box.assign(_D=pd.to_datetime(box["GAME_DATE"], errors="coerce"))
    return df.drop_duplicates(["TEAM_ID", "GAME_ID"])[["TEAM_ID", "GAME_ID", "_D", "MATCHUP", "WL", "TEAM_ABBREVIATION"]]


def _missed(logs, teams):
    """Oyuncunun takımı oynayıp kendisinin oynamadığı maçlar (DNP). Takas olduysa her takım kendi döneminde:
    ilk takım sezon başından, sonrakiler o takımdaki ilk maçtan; bir sonraki takımın ilk maçına kadar."""
    if logs.empty or teams is None or teams.empty:
        return logs.iloc[0:0]
    first = logs.sort_values("_D").groupby("TEAM_ID", sort=False)["_D"].min().sort_values()
    played = set(logs["GAME_ID"].astype(str))
    parts = []
    order = list(first.items())
    for i, (team, start) in enumerate(order):
        lo = pd.Timestamp.min if i == 0 else start
        hi = order[i + 1][1] if i + 1 < len(order) else pd.Timestamp.max
        g = teams[(teams["TEAM_ID"] == team) & (teams["_D"] >= lo) & (teams["_D"] < hi)]
        parts.append(g[~g["GAME_ID"].astype(str).isin(played)])
    out = pd.concat(parts, ignore_index=True) if parts else logs.iloc[0:0]
    return out.assign(DNP=True)


def limit_rows(rows, limit):
    """Oynadığı son `limit` maç + aradaki oynamadığı maçlar (uzun sakatlıkta gerçek maçlar kaybolmasın)."""
    out, played = [], 0
    for r in rows:
        if played >= limit:
            break
        out.append(r)
        played += 0 if r.get("dnp") else 1
    return out


def game_rows(logs, limit=GAME_LOG_LIMIT, teams=None):
    """Bir oyuncunun maçları, yeniden eskiye: [{date, opp, home, wl, dnp, MIN, PTS, ... TOV}].
    `teams` (team_games) verilirse takımının oynayıp oyuncunun çıkmadığı maçlar da 0 istatistikle (dnp) eklenir;
    `limit` oynadığı maç sayısıdır, aradaki oynamadığı maçlar ayrıca gelir."""
    if logs is None or logs.empty:
        return []
    logs = logs.assign(_D=pd.to_datetime(logs["GAME_DATE"], errors="coerce"), DNP=False)
    if teams is not None:
        missed = _missed(logs, teams)
        if not missed.empty:
            logs = pd.concat([logs, missed], ignore_index=True)
    df = logs.sort_values("_D", ascending=False)
    out = []
    for _, r in df.iterrows():
        dnp = bool(r.get("DNP"))
        opp, home = _opponent(r.get("MATCHUP"), r.get("TEAM_ABBREVIATION"))
        row = {
            "date": r["_D"].strftime("%Y-%m-%d") if pd.notna(r["_D"]) else str(r.get("GAME_DATE"))[:10],
            "opp": opp, "home": home, "wl": (r.get("WL") or None), "dnp": dnp,
            "MIN": 0 if dnp else _num(r.get("MIN")),
        }
        for c in STAT_COLS:
            row[c] = 0 if dnp else _num(r.get(c))
        out.append(row)
    return limit_rows(out, limit)


def recent_games(box, player_ids, limit=GAME_LOG_LIMIT):
    """{PLAYER_ID (str): maçlar} — sadece istenen oyuncular, oynamadığı takım maçlarıyla."""
    if box is None or box.empty:
        return {}
    wanted = {int(p) for p in player_ids}
    teams = team_games(box)
    sub = box[box["PLAYER_ID"].astype(int).isin(wanted)]
    return {str(int(pid)): game_rows(g, limit, teams) for pid, g in sub.groupby("PLAYER_ID")}


SEASON_COLS = ["date", "opp", "home", "wl", "dnp", "MIN", *STAT_COLS]


def season_games(box, player_ids):
    """Tüm sezon, yayın için sıkıştırılmış: {"cols": [...], "players": {PLAYER_ID: [[değerler], ...]}} (yeniden eskiye)."""
    rows = recent_games(box, player_ids, GAME_LOG_SEASON_LIMIT)
    return {"cols": SEASON_COLS, "players": {pid: [[r.get(c) for c in SEASON_COLS] for r in games] for pid, games in rows.items()}}


def expand_season(data, player_id):
    """season_games kaydından tek oyuncunun maçları (sözlük listesi)."""
    cols = data.get("cols") or SEASON_COLS
    return [dict(zip(cols, r)) for r in (data.get("players") or {}).get(str(player_id), [])]


def player_games(player_id, limit=GAME_LOG_LIMIT):
    """Canlı panel: tek oyuncunun son maçları (oynamadıkları dahil)."""
    box = season_box_scores()
    return game_rows(box[box["PLAYER_ID"].astype(int) == int(player_id)], limit, team_games(box))


# ---------- Gün gün maçlar (Maçlar sayfası ve takvim) ----------
BOX_ROW_COLS = ["id", "name", "home", "MIN", *STAT_COLS]


def finished(box):
    """Biten maçların satırları (sonucu belli olmayan, yani süren maçlar çıkarılır) + _DAY (YYYY-AA-GG)."""
    if box is None or box.empty:
        return pd.DataFrame(columns=["_DAY"])
    df = box[box["WL"].isin(["W", "L"])]
    return df.assign(_DAY=pd.to_datetime(df["GAME_DATE"], errors="coerce").dt.strftime("%Y-%m-%d")).dropna(subset=["_DAY"])


def box_dates(done):
    """Biten maçı olan günler, eskiden yeniye. `done`: finished()."""
    return sorted(done["_DAY"].unique())


def box_day(done, day):
    """Bir günün maçları, sıkıştırılmış: [{"home", "away", "players": [[BOX_ROW_COLS], ...]}]; oyuncular süreye göre."""
    out = []
    for gid, g in done[done["_DAY"] == day].groupby("GAME_ID", sort=True):
        teams = g.drop_duplicates("TEAM_ID")
        if len(teams) != 2:  # tek takımın satırları gelmişse skor yanlış olur
            print(f"⚠️  {day} maçı {gid} atlandı: {len(teams)} takım")
            continue
        names = list(teams["TEAM_ABBREVIATION"])
        home = next((t for t, m in zip(names, teams["MATCHUP"]) if " vs" in str(m)), names[0])
        away = names[1] if home == names[0] else names[0]
        rows = [[int(r["PLAYER_ID"]), r["PLAYER_NAME"], r["TEAM_ABBREVIATION"] == home, _num(r["MIN"]), *(_num(r[c]) for c in STAT_COLS)]
                for r in g.sort_values("MIN", ascending=False, kind="stable").to_dict("records")]
        out.append({"home": home, "away": away, "players": rows})
    return out


def expand_day(day, games):
    """box_day kaydından API yanıtı: oyuncular sözlük, skor oyuncu sayılarının toplamı."""
    items = []
    for g in games:
        players = [dict(zip(BOX_ROW_COLS, r)) for r in g["players"]]
        score = {side: int(sum(p["PTS"] or 0 for p in players if p["home"] is side)) for side in (True, False)}
        items.append({"home": g["home"], "away": g["away"], "home_score": score[True], "away_score": score[False], "players": players})
    return {"date": day, "games": items}


def pick_days(dates, start, end):
    """İstenen aralıktaki maç günleri; aralık verilmezse son maç günü."""
    if not start:
        return dates[-1:]
    return [d for d in dates if start <= d <= (end or start)]


def games_between(start=None, end=None):
    """{"dates": sezonun maç günleri, "days": [{date, games}]}. Yayın modunda yayından, değilse kutu skorlardan."""
    if public.enabled():
        dates, read = public.box_dates(), public.box_day
    else:
        done = finished(season_box_scores())
        dates, read = box_dates(done), lambda d: box_day(done, d)
    return {"dates": dates, "days": [expand_day(d, read(d)) for d in pick_days(dates, start, end)]}


def roster_player_ids(player_table, rosters):
    """Kadrolardaki oyuncuların NBA ID'leri (isim eşleştirmesiyle, attach_owners ile aynı kural)."""
    names = {norm(p) for info in rosters.values() for p in info.get("players", [])}
    if player_table is None or player_table.empty or not names:
        return []
    n = player_table["PLAYER_NAME"].map(norm)
    s = n.map(short_key)
    hit = player_table[n.isin(names) | s.isin(names)]
    return sorted(int(x) for x in hit["PLAYER_ID"])
