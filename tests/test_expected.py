"""Beklenen ortalama (az maçlı oyuncu) ve sakatlığa duyarlı oynama oranı."""
from datetime import date

import pandas as pd
import pytest

from app.config import TOTAL_COLS
from app.services.players import apply_availability, apply_expected


def _frame(gp, pts_tot, fgm_tot, fga_tot):
    """Tek oyunculuk bu sezon tablosu ({c}_TOT dahil)."""
    row = {"PLAYER_ID": 1, "PLAYER_NAME": "Kon Knueppel", "GP": gp}
    for c in TOTAL_COLS:
        row[f"{c}_TOT"] = 0.0
    row.update(PTS_TOT=pts_tot, FGM_TOT=fgm_tot, FGA_TOT=fga_tot, MIN_TOT=6.0 * gp)
    g = max(gp, 1)
    for c in TOTAL_COLS:
        row[c] = round(row[f"{c}_TOT"] / g, 1)
    row.update(FG_PCT=round(fgm_tot / fga_tot, 3) if fga_tot else 0, FT_PCT=0, FG3_PCT=0, ATO=0)
    return pd.DataFrame([row])


def _prev(gp, pts, fgm, fga, minutes=32.0):
    row = {"PLAYER_ID": 1, "GP": gp, **{c: 0.0 for c in TOTAL_COLS}}
    row.update(PTS=pts * gp, FGM=fgm * gp, FGA=fga * gp, MIN=minutes * gp)
    return pd.DataFrame([row])


def test_one_game_mostly_previous_season():
    # Bu sezon 1 maç, 6 dk, 2 sayı; geçen sezon 70 maç 19 sayı ortalama
    df, pg = apply_expected(_frame(1, 2, 1, 4), _prev(70, 19, 7, 15))
    r = df.iloc[0]
    assert r["EXP_W"] == pytest.approx(0.04)
    assert r["PTS"] == pytest.approx(0.04 * 2 + 0.96 * 19, abs=0.01)
    assert r["PTS_RAW"] == 2 and r["MIN_RAW"] == 6
    assert r["MIN"] > 15  # Z havuzuna girer
    # Oran harmanlanmış isabet/denemeden
    fgm, fga = 0.04 * 1 + 0.96 * 7, 0.04 * 4 + 0.96 * 15
    assert r["FG_PCT"] == pytest.approx(fgm / fga, abs=0.001)
    assert pg["PTS"].iloc[0] == pytest.approx(r["PTS"], abs=0.01)


@pytest.mark.parametrize("gp,w", [(2, 0.16), (3, 0.36), (4, 0.64)])
def test_weight_grows_with_games(gp, w):
    df, _ = apply_expected(_frame(gp, 10 * gp, 4 * gp, 9 * gp), _prev(70, 20, 7, 15))
    assert df.iloc[0]["EXP_W"] == pytest.approx(w)


def test_five_games_and_rookies_untouched():
    for frame, prev in (
        (_frame(5, 50, 20, 45), _prev(70, 20, 7, 15)),   # 5+ maç: sadece bu sezon
        (_frame(1, 2, 1, 4), _prev(0, 0, 0, 0).iloc[0:0]),  # çaylak: geçen sezon yok
    ):
        before = frame.copy()
        df, _ = apply_expected(frame, prev)
        r = df.iloc[0]
        assert r["EXP_W"] == 1 and pd.isna(r["PTS_RAW"])
        assert r["PTS"] == before.iloc[0]["PTS"] and r["FG_PCT"] == before.iloc[0]["FG_PCT"]


def _avail_frame(**kw):
    row = {"PLAYER_NAME": "Kon Knueppel", "GP": 1, "TEAM_GP": 15, "GP_REMAINING": 67, "INJ_STATUS": "Out", "PREV_GP": 70}
    row.update(kw)
    return pd.DataFrame([row])


def test_availability_excludes_injury_games(monkeypatch):
    import app.services.players as players

    # Günde ~0.5 maç: 28 gün Out = 14 maç kaçırıldı -> 1 / (15 - 14) = 1
    monkeypatch.setattr(players, "season_end_date", lambda: date.today() + pd.Timedelta(days=134).to_pytimedelta())
    df = apply_availability(_avail_frame(), {"kon knueppel": 28})
    assert df.iloc[0]["GP_MISSED_PAST"] == pytest.approx(14, abs=0.1)
    assert df.iloc[0]["AVAILABILITY"] == pytest.approx(1.0, abs=0.01)


def test_availability_partial_records_use_previous_season(monkeypatch):
    import app.services.players as players

    # Ekrandaki durum: 15 takım maçında 1 maç, kayıtta sadece 8 gün Out (~3.8 maç) -> eski hesap ~0.09
    monkeypatch.setattr(players, "season_end_date", lambda: date.today() + pd.Timedelta(days=141).to_pytimedelta())
    df = apply_availability(_avail_frame(GP_REMAINING=67), {"kon knueppel": 8})
    assert df.iloc[0]["AVAILABILITY"] == pytest.approx(70 / 82, abs=0.001)
    # Geçen sezonu yoksa (çaylak) kayıttan hesaplanan oran kalır
    rookie = apply_availability(_avail_frame(GP_REMAINING=67, PREV_GP=0), {"kon knueppel": 8})
    assert rookie.iloc[0]["AVAILABILITY"] < 0.2


def test_availability_fallbacks():
    # Kayıt yok + şu an sakat -> geçen sezonun oranı
    assert apply_availability(_avail_frame(), None).iloc[0]["AVAILABILITY"] == pytest.approx(70 / 82, abs=0.001)
    # Kayıt yok + sağlıklı -> eski hesap (GP / takım maçı)
    healthy = apply_availability(_avail_frame(GP=12, INJ_STATUS=""), {})
    assert healthy.iloc[0]["AVAILABILITY"] == pytest.approx(12 / 15, abs=0.001)


def test_players_endpoint_has_expected_fields(client):
    item = client.get("/api/v1/players", params={"limit": 1}).json()["items"][0]
    for k in ("EXP_W", "PREV_GP", "AVAILABILITY", "GP_MISSED_PAST", "PTS_RAW"):
        assert k in item
