"""stats.nba.com verileri (nba_api)."""

import pandas as pd
from nba_api.stats.endpoints import (
    leaguedashplayerstats,
    leaguedashteamstats,
    leaguegamelog,
    playergamelogs,
    playerindex,
    scheduleleaguev2,
)

GAME_LOG_TIMEOUT = 90  # sezonun tüm maç kayıtları büyük; varsayılan 30 sn yetmeyebilir


def player_stats(season, per_mode="PerGame", date_from=None, date_to=None):
    """Oyuncu istatistikleri. per_mode: 'PerGame' veya 'Totals'. Tarihler datetime."""
    kwargs = {"season": season, "per_mode_detailed": per_mode}
    if date_from:
        kwargs["date_from_nullable"] = date_from.strftime("%m/%d/%Y")
    if date_to:
        kwargs["date_to_nullable"] = date_to.strftime("%m/%d/%Y")
    return leaguedashplayerstats.LeagueDashPlayerStats(**kwargs).get_data_frames()[0]


def team_totals(season):
    """Takım toplamları (oynanan maç sayısı için)."""
    return leaguedashteamstats.LeagueDashTeamStats(
        season=season, per_mode_detailed="Totals"
    ).get_data_frames()[0]


INDEX_COLS = ["PLAYER_ID", "PLAYER_NAME", "TEAM_ID", "TEAM_ABBREVIATION", "POSITION"]


def player_index(season):
    """Sezonun NBA kadrolarındaki tüm oyuncular (maç oynamamış sakatlar ve çaylaklar dahil) ve pozisyonları
    (G, F, C, G-F ...). Sütunlar: INDEX_COLS. Takımı olmayanlar (TEAM_ID 0) çıkarılır."""
    df = playerindex.PlayerIndex(season=season).get_data_frames()[0]
    df = df.rename(columns={"PERSON_ID": "PLAYER_ID"})
    df["PLAYER_NAME"] = (df["PLAYER_FIRST_NAME"].fillna("") + " " + df["PLAYER_LAST_NAME"].fillna("")).str.strip()
    df = df[pd.to_numeric(df["TEAM_ID"], errors="coerce").fillna(0) > 0]
    return df[INDEX_COLS].reset_index(drop=True)


def player_game_logs(season):
    """Normal sezonda oynanan maçlar (oyuncu başına maç başına satır). Sütunlar: PLAYER_ID, TEAM_ID, GAME_ID, GAME_DATE, MIN."""
    df = playergamelogs.PlayerGameLogs(
        season_nullable=season, season_type_nullable="Regular Season", timeout=GAME_LOG_TIMEOUT
    ).get_data_frames()[0]
    return df[["PLAYER_ID", "TEAM_ID", "GAME_ID", "GAME_DATE", "MIN"]]


BOX_COLS = ["PLAYER_ID", "PLAYER_NAME", "TEAM_ID", "TEAM_ABBREVIATION", "GAME_ID", "GAME_DATE", "MATCHUP", "WL",
            "MIN", "PTS", "REB", "AST", "STL", "BLK", "FG3M", "FGM", "FGA", "FTM", "FTA", "TOV"]


def player_box_scores(season):
    """Normal sezonda oynanan maçların kutu skorları (oyuncu başına maç başına satır). Sütunlar: BOX_COLS."""
    df = playergamelogs.PlayerGameLogs(
        season_nullable=season, season_type_nullable="Regular Season", timeout=GAME_LOG_TIMEOUT
    ).get_data_frames()[0]
    return df[[c for c in BOX_COLS if c in df.columns]]


def team_game_logs(season):
    """Takımların normal sezonda oynadığı maçlar. Sütunlar: TEAM_ID, GAME_ID, GAME_DATE."""
    df = leaguegamelog.LeagueGameLog(
        season=season, player_or_team_abbreviation="T", season_type_all_star="Regular Season",
        timeout=GAME_LOG_TIMEOUT,
    ).get_data_frames()[0]
    return df[["TEAM_ID", "GAME_ID", "GAME_DATE"]]


def season_schedule(season):
    """Sezonun tüm normal sezon takvimi, takım başına satır. Sütunlar: TEAM_ID, GAME_ID, GAME_DATE."""
    df = scheduleleaguev2.ScheduleLeagueV2(season=season, timeout=GAME_LOG_TIMEOUT).get_data_frames()[0]
    df = df[df["gameId"].astype(str).str.startswith("002")]  # 002 = normal sezon
    date_col = "gameDateEst" if "gameDateEst" in df else "gameDate"
    rows = []
    for side in ("homeTeam_teamId", "awayTeam_teamId"):
        rows.append(pd.DataFrame({"TEAM_ID": df[side], "GAME_ID": df["gameId"], "GAME_DATE": df[date_col]}))
    return pd.concat(rows, ignore_index=True)


def season_games(season):
    """Normal sezonun tüm maçları, maç başına satır. Sütunlar: DATE (ABD Doğu, YYYY-AA-GG), HOME, AWAY (takım kısaltması),
    START (UTC, ISO; kaynakta yoksa boş). Rakibi belli olmayan maçlar (NBA Kupası yer tutucuları) atlanır."""
    df = scheduleleaguev2.ScheduleLeagueV2(season=season, timeout=GAME_LOG_TIMEOUT).get_data_frames()[0]
    df = df[df["gameId"].astype(str).str.startswith("002")]
    date_col = "gameDateEst" if "gameDateEst" in df else "gameDate"
    out = pd.DataFrame({
        "DATE": pd.to_datetime(df[date_col].astype(str).str[:10], errors="coerce").dt.strftime("%Y-%m-%d"),
        "HOME": df["homeTeam_teamTricode"].fillna(""), "AWAY": df["awayTeam_teamTricode"].fillna(""),
        "START": df["gameDateTimeUTC"].fillna("").astype(str) if "gameDateTimeUTC" in df else "",
    })
    return out[(out["HOME"] != "") & (out["AWAY"] != "") & out["DATE"].notna()].reset_index(drop=True)
