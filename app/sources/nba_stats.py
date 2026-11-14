"""stats.nba.com verileri (nba_api)."""

from nba_api.stats.endpoints import leaguedashplayerstats, leaguedashteamstats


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


