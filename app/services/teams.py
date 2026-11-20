"""Fantazi takım toplamları ve kategori sıralamaları."""
import pandas as pd

from app.config import CATS, COUNTING, LONG_INJURY_GAMES


def _clean(v):
    return None if v is None or (isinstance(v, float) and pd.isna(v)) else v


def _pct(made, att):
    return round(float(made / att), 3) if att else 0


def team_summaries(df, rosters, exclude_injured=False):
    """Her fantazi takım için kategori toplamları, Z-skorları ve sıraları (TOTAL_Z'ye göre sıralı).

    Maç başı toplamlar ve Z-skorları: LONG_INJURY_GAMES'ten fazla maç kaçıracak oyuncular katılmaz.
    exclude_injured=True -> şu an 'Out' olan tüm oyuncular da katılmaz.
    Kalan sezon (ROS) toplamları tüm kadrodan: sakatlıkla kaçacak maçlar oyuncu tahmininden zaten düşülmüş.
    df, attach_owners() uygulanmış oyuncu tablosu olmalı.
    """
    rows = []
    for team, info in rosters.items():
        t_all = df[df["FANTASY_TEAM"] == team]
        missed = t_all["GP_MISSED_INJ"].fillna(0) if "GP_MISSED_INJ" in t_all else pd.Series(0, index=t_all.index)
        long_out = missed > LONG_INJURY_GAMES
        mask = ~long_out
        if exclude_injured:
            mask &= ~t_all["INJ_STATUS"].str.lower().str.startswith("out")
        t = t_all[mask]
        row = {
            "TEAM": team,
            "RANK": info.get("rank"),
            "RECORD": info.get("record"),
            "MANAGER": info.get("manager"),
            "PLAYERS": int(len(t)),
            "INJURED": [
                {
                    "name": r.PLAYER_NAME, "status": r.INJ_STATUS, "return": _clean(r.INJ_RETURN),
                    "missed": _clean(getattr(r, "GP_MISSED_INJ", None)), "excluded": not keep,
                }
                for r, keep in zip(t_all.itertuples(), mask)
                if r.INJ_STATUS != ""
            ],
        }
        for c in COUNTING:
            row[c] = round(float(t[c].sum()), 1)
        row["FG_PCT"] = _pct(t["FGM"].sum(), t["FGA"].sum())
        row["FT_PCT"] = _pct(t["FTM"].sum(), t["FTA"].sum())
        for c in CATS:
            row[f"{c}_Z"] = round(float(t[f"{c}_Z"].sum()), 2)
        row["TOTAL_Z"] = round(float(t["TOTAL_Z"].sum()), 2)

        # Kalan sezon tahmini toplamları
        if "PTS_ROS" in t_all:
            for c in COUNTING:
                row[f"{c}_ROS"] = round(float(t_all[f"{c}_ROS"].sum()), 0)
            row["FG_PCT_ROS"] = _pct(t_all["FGM_ROS"].sum(), t_all["FGA_ROS"].sum())
            row["FT_PCT_ROS"] = _pct(t_all["FTM_ROS"].sum(), t_all["FTA_ROS"].sum())
            row["GP_ROS"] = round(float(t_all["GP_ROS"].sum()), 0)
        rows.append(row)

    if not rows:
        return []
    out = pd.DataFrame(rows)
    # Sıra, tabloda gösterilen değere göre (1 = ligin en iyisi). Z toplamına göre sıralamak yanlış:
    # oyuncu sayıları farklı olduğundan Z toplamı ile değer toplamı aynı sırayı vermez.
    for c in CATS:
        out[f"{c}_RANK"] = out[c].rank(ascending=(c == "TOV"), method="min").astype(int)
        if f"{c}_ROS" in out:
            out[f"{c}_ROS_RANK"] = out[f"{c}_ROS"].rank(ascending=(c == "TOV"), method="min").astype(int)
    out = out.sort_values("TOTAL_Z", ascending=False)
    records = out.astype(object).where(pd.notna(out), None).to_dict(orient="records")
    for r in records:
        for k, v in r.items():
            if hasattr(v, "item"):
                r[k] = v.item()
    return records
