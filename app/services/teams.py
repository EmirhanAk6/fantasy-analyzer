"""Fantazi takım toplamları ve kategori sıralamaları."""
import pandas as pd

from app.config import CATS, COUNTING


def _clean(v):
    return None if v is None or (isinstance(v, float) and pd.isna(v)) else v


def team_summaries(df, rosters, exclude_injured=False):
    """Her fantazi takım için kategori toplamları, Z-skorları ve sıraları (TOTAL_Z'ye göre sıralı).

    exclude_injured=True -> şu an 'Out' olan oyuncular toplamlara katılmaz.
    df, attach_owners() uygulanmış oyuncu tablosu olmalı.
    """
    rows = []
    for team, info in rosters.items():
        t_all = df[df["FANTASY_TEAM"] == team]
        out_mask = t_all["INJ_STATUS"].str.lower().str.startswith("out")
        t = t_all[~out_mask] if exclude_injured else t_all
        row = {
            "TEAM": team,
            "RANK": info.get("rank"),
            "RECORD": info.get("record"),
            "MANAGER": info.get("manager"),
            "PLAYERS": int(len(t)),
            "INJURED": [
                {"name": r.PLAYER_NAME, "status": r.INJ_STATUS, "return": _clean(r.INJ_RETURN)}
                for r in t_all[t_all["INJ_STATUS"] != ""].itertuples()
            ],
        }
        for c in COUNTING:
            row[c] = round(float(t[c].sum()), 1)
        row["FG_PCT"] = round(float(t["FGM"].sum() / t["FGA"].sum()), 3) if t["FGA"].sum() else 0
        row["FT_PCT"] = round(float(t["FTM"].sum() / t["FTA"].sum()), 3) if t["FTA"].sum() else 0
        for c in CATS:
            row[f"{c}_Z"] = round(float(t[f"{c}_Z"].sum()), 2)
        row["TOTAL_Z"] = round(float(t["TOTAL_Z"].sum()), 2)
        rows.append(row)

    if not rows:
        return []
    out = pd.DataFrame(rows)
    # Sıra, tabloda gösterilen değere göre (1 = ligin en iyisi). Z toplamına göre sıralamak yanlış:
    # oyuncu sayıları farklı olduğundan Z toplamı ile değer toplamı aynı sırayı vermez.
    for c in CATS:
        out[f"{c}_RANK"] = out[c].rank(ascending=(c == "TOV"), method="min").astype(int)
    out = out.sort_values("TOTAL_Z", ascending=False)
    records = out.astype(object).where(pd.notna(out), None).to_dict(orient="records")
    for r in records:
        for k, v in r.items():
            if hasattr(v, "item"):
                r[k] = v.item()
    return records
