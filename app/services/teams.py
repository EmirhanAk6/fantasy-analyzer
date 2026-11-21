"""Fantazi takım toplamları ve kategori sıralamaları."""
import pandas as pd

from app.config import CATS, LONG_INJURY_GAMES, LOWER_IS_BETTER, RATIO_CATS


def _clean(v):
    return None if v is None or (isinstance(v, float) and pd.isna(v)) else v


def _ratio(cat, made, att):
    return round(float(made / att), 2 if cat == "ATO" else 3) if att else 0


def _sum(df, col):
    """Sütun toplamı; eski yayın verisinde sütun yoksa 0 (yeni kategori sütunları henüz gönderilmemiş olabilir)."""
    return df[col].sum() if col in df else 0


def team_summaries(df, rosters, exclude_injured=False, cats=CATS):
    """Her fantazi takım için ligin kategorilerinde (cats) toplamlar, Z-skorları ve sıralar (TOTAL_Z'ye göre sıralı).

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
        for c in cats:
            if c in RATIO_CATS:
                made, att = RATIO_CATS[c]
                row[c] = _ratio(c, _sum(t, made), _sum(t, att))
            else:
                row[c] = round(float(t[c].sum()), 1) if c in t else 0
            row[f"{c}_Z"] = round(float(t[f"{c}_Z"].sum()), 2) if f"{c}_Z" in t else 0
        row["TOTAL_Z"] = round(float(t["TOTAL_Z"].sum()), 2)

        # Kalan sezon tahmini toplamları
        if "PTS_ROS" in t_all:
            for c in cats:
                if c in RATIO_CATS:
                    made, att = RATIO_CATS[c]
                    row[f"{c}_ROS"] = _ratio(c, _sum(t_all, f"{made}_ROS"), _sum(t_all, f"{att}_ROS"))
                elif f"{c}_ROS" in t_all:
                    row[f"{c}_ROS"] = round(float(t_all[f"{c}_ROS"].sum()), 0)
            row["GP_ROS"] = round(float(t_all["GP_ROS"].sum()), 0)
        rows.append(row)

    if not rows:
        return []
    out = pd.DataFrame(rows)
    # Sıra, tabloda gösterilen değere göre (1 = ligin en iyisi). Z toplamına göre sıralamak yanlış:
    # oyuncu sayıları farklı olduğundan Z toplamı ile değer toplamı aynı sırayı vermez.
    for c in cats:
        low = c in LOWER_IS_BETTER
        out[f"{c}_RANK"] = out[c].rank(ascending=low, method="min").astype(int)
        if f"{c}_ROS" in out:
            out[f"{c}_ROS_RANK"] = out[f"{c}_ROS"].rank(ascending=low, method="min").astype(int)
    out = out.sort_values("TOTAL_Z", ascending=False)
    records = out.astype(object).where(pd.notna(out), None).to_dict(orient="records")
    for r in records:
        for k, v in r.items():
            if hasattr(v, "item"):
                r[k] = v.item()
    return records
