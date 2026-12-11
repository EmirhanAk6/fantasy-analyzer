"""Bu sezon hiç maç oynamamış kadro oyuncuları (uzun süreli sakat, forma giymemiş çaylak) tabloda görünmeli."""
import copy

import pandas as pd

from app.config import TOTAL_COLS
from app.services.players import add_unplayed
from app.services.season import current_season
from tests.conftest import PG, POSITIONS, RECENT, ROSTERS, TOT

INJURED_ID, ROOKIE_ID = 2000, 2001
EXTRA = pd.DataFrame({
    "PLAYER_ID": [INJURED_ID, ROOKIE_ID], "PLAYER_NAME": ["Donte DiVincenzo", "Rookie Unplayed"],
    "TEAM_ID": [1610612700, 1610612701], "TEAM_ABBREVIATION": ["T0", "T1"], "POSITION": ["G", "F"],
})


def _prev_totals():
    """Geçen sezon: DiVincenzo 82 maç, maç başı 30 dk, 12 sayı, 2.6 üçlük, 1.3 top çalma."""
    row = {"PLAYER_ID": INJURED_ID, "PLAYER_NAME": "Donte DiVincenzo", "GP": 82, **{c: 0.0 for c in TOTAL_COLS}}
    per_game = {"MIN": 30.4, "PTS": 12.2, "REB": 4.1, "AST": 3.8, "STL": 1.3, "FG3M": 2.6, "FG3A": 6.9,
                "FGM": 4.3, "FGA": 10.2, "FTM": 1.0, "FTA": 1.2, "TOV": 1.4}
    row.update({c: v * 82 for c, v in per_game.items()})
    return pd.concat([TOT, pd.DataFrame([row])], ignore_index=True)


def test_add_unplayed_adds_missing_with_zero_games():
    df = PG[["PLAYER_ID", "TEAM_ID", "PLAYER_NAME", "TEAM_ABBREVIATION", "GP", "MIN", "PTS"]].copy()
    out = add_unplayed(df, pd.concat([POSITIONS, EXTRA], ignore_index=True))
    assert len(out) == len(df) + 2  # zaten olanlar (1000, 1001) tekrar eklenmez
    new = out[out["PLAYER_ID"] == INJURED_ID].iloc[0]
    assert new["GP"] == 0 and new["PTS"] == 0 and new["TEAM_ABBREVIATION"] == "T0"
    assert add_unplayed(df, None) is df


def test_unplayed_rostered_player_listed(client, monkeypatch):
    from app.sources import nba_stats, yahoo_web

    season = current_season()

    def fake_player_stats(s, per_mode="PerGame", date_from=None, date_to=None):
        if s != season:
            return _prev_totals()
        return (PG if per_mode == "PerGame" else RECENT if date_from else TOT).copy()

    rosters = copy.deepcopy(ROSTERS)
    rosters["Team 1"]["players"] += ["Donte DiVincenzo", "Rookie Unplayed"]
    monkeypatch.setattr(nba_stats, "player_stats", fake_player_stats)
    monkeypatch.setattr(nba_stats, "player_index", lambda s: pd.concat([POSITIONS, EXTRA], ignore_index=True))
    monkeypatch.setattr(yahoo_web, "league_rosters", lambda lid: copy.deepcopy(rosters))

    items = client.get("/api/v1/players", params={"fantasy_team": "Team 1", "limit": 100}).json()["items"]
    by_id = {p["PLAYER_ID"]: p for p in items}
    # Bu sezon oynamadı: ortalaması tamamen geçen sezondan, Z değeri var, kadroda eşleşti
    donte = by_id[INJURED_ID]
    assert donte["GP"] == 0 and donte["FANTASY_TEAM"] == "Team 1" and donte["POSITION"] == "G"
    assert donte["PTS"] == 12.2 and donte["MIN"] == 30.4 and donte["EXP_W"] == 0
    assert donte["TOTAL_Z"] != 0
    # Geçen sezonu da olmayan çaylak sıfırlarla görünür
    rookie = by_id[ROOKIE_ID]
    assert rookie["GP"] == 0 and rookie["PTS"] == 0 and rookie["POSITION"] == "F"

    # Eşleşmeyen listesinde değiller
    teams = client.get("/api/v1/leagues/123/teams").json()
    unmatched = " ".join(teams.get("unmatched") or [])
    assert "DiVincenzo" not in unmatched and "Rookie Unplayed" not in unmatched


def test_unplayed_free_agent_not_listed_and_not_in_pool(client, monkeypatch):
    from app.sources import nba_stats

    season = current_season()
    monkeypatch.setattr(nba_stats, "player_stats", lambda s, per_mode="PerGame", date_from=None, date_to=None:
                        _prev_totals() if s != season else (PG if per_mode == "PerGame" else RECENT if date_from else TOT).copy())
    before = client.get("/api/v1/players", params={"limit": 100}).json()["items"]
    from app.services import players
    players._cache.clear()
    monkeypatch.setattr(nba_stats, "player_index", lambda s: pd.concat([POSITIONS, EXTRA], ignore_index=True))
    after = client.get("/api/v1/players", params={"limit": 100}).json()["items"]
    # Takımı olmayan ve bu sezon oynamamış oyuncu serbest oyuncu listesine girmez
    assert INJURED_ID not in {p["PLAYER_ID"] for p in after}
    # Z havuzu değişmez: diğer oyuncuların Z'leri aynı kalır
    z_before = {p["PLAYER_ID"]: p["TOTAL_Z"] for p in before}
    z_after = {p["PLAYER_ID"]: p["TOTAL_Z"] for p in after}
    assert z_before == z_after
