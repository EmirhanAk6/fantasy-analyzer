"""Oyuncu tablosu: istatistikler, Z-skorlar, kalan sezon (ROS) tahmini, form, sakatlık."""
import threading
from datetime import datetime, timedelta

import numpy as np
import pandas as pd

from app.config import (
    BASE_COLS,
    CATS,
    COUNTING_ALL,
    LOWER_IS_BETTER,
    RATIO_CATS,
    FORM_DAYS,
    FORM_FULL_GAMES,
    FORM_WEIGHT,
    MIN_MINUTES,
    SEASON_GAMES,
    STATS_CACHE_SECONDS,
    TOTAL_COLS,
)
from app.services import public
from app.services.cache import TTLCache
from app.services.injuries import apply_injuries
from app.services.names import norm, short_key
from app.services.season import current_season
from app.sources import nba_stats

_cache = TTLCache(STATS_CACHE_SECONDS)
_build_lock = threading.Lock()  # aynı anda gelen istekler nba_api'yi iki kez çağırmasın


def to_records(df):
    """DataFrame -> JSON'a uygun liste (NaN/NaT -> None, numpy tipleri -> Python)."""
    clean = df.astype(object).where(pd.notna(df), None)
    records = clean.to_dict(orient="records")
    for row in records:
        for k, v in row.items():
            if isinstance(v, np.generic):
                row[k] = v.item()
    return records


def build_player_table():
    """Tüm oyuncuların hesaplanmış tablosu (10 dk önbellek). Kopya döner.
    Yayın modunda bilgisayardaki panelin gönderdiği tablo kullanılır."""
    if public.enabled():
        return public.player_table()
    cached = _cache.get()
    if cached is not None:
        return cached.copy()
    with _build_lock:
        cached = _cache.get()
        if cached is not None:
            return cached.copy()
        df = _compute_player_table()
        _cache.set(df)
        return df.copy()


def _compute_player_table():
    season = current_season()
    raw = nba_stats.player_stats(season, "PerGame")
    totals = nba_stats.player_stats(season, "Totals")
    team_stats = nba_stats.team_totals(season)

    # Son 15 gün (toplam) -> maç başı form ortalaması
    try:
        today = datetime.now()
        recent = nba_stats.player_stats(season, "Totals", date_from=today - timedelta(days=FORM_DAYS), date_to=today)
    except Exception:
        recent = pd.DataFrame(columns=["PLAYER_ID", "GP"] + TOTAL_COLS)

    df = raw[["PLAYER_ID", "TEAM_ID"] + BASE_COLS].copy()
    # Double/triple-double sayıları maç başı modda da toplam gelebilir: maç başı değeri toplamdan hesaplanır
    dd = totals[["PLAYER_ID", "DD2", "TD3"]].rename(columns={"DD2": "_DD2", "TD3": "_TD3"})
    df = df.merge(dd, on="PLAYER_ID", how="left")
    gp = df["GP"].replace(0, float("nan"))
    for c in ("DD2", "TD3"):
        df[c] = (df[f"_{c}"].fillna(0) / gp).fillna(0).round(2)
    df = df.drop(columns=["_DD2", "_TD3"])
    df["ATO"] = (df["AST"] / df["TOV"].replace(0, float("nan"))).round(2)
    # Pozisyonlar (G, F, C, G-F ...); kaynak hata verirse "-" kalır
    try:
        positions = nba_stats.player_positions(season)
        df = df.merge(positions, on="PLAYER_ID", how="left")
        df["POSITION"] = df["POSITION"].fillna("-")
    except Exception:
        df["POSITION"] = "-"

    # --- Şu ana kadarki toplamlar ---
    totals = totals[["PLAYER_ID"] + TOTAL_COLS].rename(columns={c: f"{c}_TOT" for c in TOTAL_COLS})
    df = df.merge(totals, on="PLAYER_ID", how="left")

    # --- Kalan sezon tahmini ---
    # Kalan maç = 82 - oyuncunun NBA takımının oynadığı maç
    # Beklenen maç = kalan maç x (oyuncu maçı / takım maçı)  -> sakatlık/rotasyon payı
    team_gp = dict(zip(team_stats["TEAM_ID"], team_stats["GP"]))
    df["TEAM_GP"] = df["TEAM_ID"].map(team_gp).fillna(df["GP"])
    remaining = (SEASON_GAMES - df["TEAM_GP"]).clip(lower=0)
    availability = (df["GP"] / df["TEAM_GP"].replace(0, float("nan"))).clip(upper=1).fillna(0)
    df["GP_REMAINING"] = remaining.astype(int)
    # Sakatlık: dönüş tarihine kadar kaçırılacak maçlar düşülür
    df = apply_injuries(df)
    df["GP_ROS"] = ((remaining - df["GP_MISSED_INJ"]).clip(lower=0) * availability).round(1)

    # Son 15 gün maç başı ortalamaları
    recent = recent[["PLAYER_ID", "GP"] + TOTAL_COLS].rename(
        columns={"GP": "GP_L15", **{c: f"{c}_L15T" for c in TOTAL_COLS}}
    )
    df = df.merge(recent, on="PLAYER_ID", how="left")
    df["GP_L15"] = df["GP_L15"].fillna(0).astype(int)
    gp15 = df["GP_L15"].replace(0, float("nan"))

    # Form ağırlığı: son 15 günde maç sayısı arttıkça 0 -> FORM_WEIGHT
    df["FORM_W"] = (FORM_WEIGHT * (df["GP_L15"] / FORM_FULL_GAMES).clip(upper=1)).round(2)

    # Yeni sütunlar sözlükte toplanıp tek seferde eklenir (pandas'ta tek tek eklemek yavaş)
    new = {}
    for c in TOTAL_COLS:
        df[f"{c}_TOT"] = df[f"{c}_TOT"].fillna(0)
        season_pg = df[f"{c}_TOT"] / df["GP"].replace(0, float("nan"))
        form_pg = df[f"{c}_L15T"] / gp15
        new[f"{c}_L15"] = form_pg.fillna(0).round(1)
        blended = (1 - df["FORM_W"]) * season_pg + df["FORM_W"] * form_pg.fillna(season_pg)
        new[f"{c}_ROS"] = (blended * df["GP_ROS"]).fillna(0).round(1)
    df = _add(df.drop(columns=[f"{c}_L15T" for c in TOTAL_COLS]), new)

    # Oran kategorilerinin son 15 gün değeri (FG%, FT%, 3PT%, A/T)
    new = {}
    for cat, (made, att) in RATIO_CATS.items():
        digits = 2 if cat == "ATO" else 3
        new[f"{cat}_L15"] = (df[f"{made}_L15"] / df[f"{att}_L15"].replace(0, float("nan"))).fillna(0).round(digits)
    df = _add(df, new)

    # Ortalama/standart sapma sadece 15+ dakika oynayan havuzdan,
    # ama skorlar herkese uygulanır (kadrodaki yedekler de değer alsın diye).
    # Oranlar hacim ağırlıklı: impact = pay − payda × lig oranı (az şut atıp yüksek yüzde tutturan şişmesin)
    pool = df[df["MIN"] >= MIN_MINUTES]
    league_ratio = {cat: pool[made].sum() / pool[att].sum() for cat, (made, att) in RATIO_CATS.items()}
    df = _add(df, {f"{cat}_IMPACT": df[made] - df[att] * league_ratio[cat] for cat, (made, att) in RATIO_CATS.items()})
    pool = df[df["MIN"] >= MIN_MINUTES]

    def zscore(values, ref):
        std = ref.std()
        return (values - ref.mean()) / std if std else values * 0

    new = {}
    for cat in COUNTING_ALL:
        sign = -1 if cat in LOWER_IS_BETTER else 1
        new[f"{cat}_Z"] = sign * zscore(df[cat], pool[cat])
        # Son 15 gün Z-skoru (aynı lig ortalamasına göre)
        new[f"{cat}_Z_L15"] = sign * zscore(df[f"{cat}_L15"], pool[cat])
    for cat, (made, att) in RATIO_CATS.items():
        impact = pool[f"{cat}_IMPACT"]
        new[f"{cat}_Z"] = zscore(df[f"{cat}_IMPACT"], impact)
        new[f"{cat}_Z_L15"] = zscore(df[f"{made}_L15"] - df[f"{att}_L15"] * league_ratio[cat], impact)
    df = _add(df, {k: v.fillna(0) for k, v in new.items()})
    # Toplam Z varsayılan 9 kategoriyle; lige özel toplam apply_categories() ile
    apply_categories(df, CATS)

    df["NORM"] = df["PLAYER_NAME"].map(norm)
    df["SHORT"] = df["NORM"].map(short_key)
    return df


def _add(df, cols):
    """Sütunları tek seferde ekler (varsa üzerine yazar)."""
    return pd.concat([df.drop(columns=[c for c in cols if c in df]), pd.DataFrame(cols, index=df.index)], axis=1)


def apply_categories(df, cats):
    """TOTAL_Z, TOTAL_Z_L15 ve FORM_TREND'i verilen kategorilerle (ligin kategorileri) yeniden hesaplar.
    Eski yayın verisinde olmayan kategori sütunları 0 sayılır. df'yi değiştirir ve döndürür."""
    def total(suffix):
        cols = [f"{c}_Z{suffix}" for c in cats]
        return df.reindex(columns=cols).fillna(0).sum(axis=1)

    df["TOTAL_Z"] = total("")
    has_form = df["GP_L15"] > 0 if "GP_L15" in df else pd.Series(False, index=df.index)
    df["TOTAL_Z_L15"] = total("_L15").where(has_form, 0).round(2)
    df["FORM_TREND"] = (df["TOTAL_Z_L15"] - df["TOTAL_Z"]).where(has_form, 0).round(2)
    return df


def attach_owners(df, rosters):
    """FANTASY_TEAM sütununu ekler; NBA verisinde bulunamayan kadro oyuncularını da döndürür."""
    owner = {norm(p): team for team, info in rosters.items() for p in info["players"]}
    df["FANTASY_TEAM"] = [
        owner.get(n) or owner.get(s) or "Free Agent" for n, s in zip(df["NORM"], df["SHORT"])
    ]
    known = set(df["NORM"]) | set(df["SHORT"])
    unmatched = [
        f"{p} ({team})"
        for team, info in rosters.items()
        for p in info["players"]
        if norm(p) not in known
    ]
    return df, unmatched


def player_rows(df, min_minutes=MIN_MINUTES):
    """Panelde listelenecek oyuncular: dakika sınırını geçenler + bir fantazi takımda olanlar (TOTAL_Z'ye göre sıralı)."""
    active = df[(df["MIN"] >= min_minutes) | (df["FANTASY_TEAM"] != "Free Agent")]
    active = active.sort_values("TOTAL_Z", ascending=False).copy()
    active["TOTAL_Z"] = active["TOTAL_Z"].round(2)
    return active.drop(columns=["NORM", "SHORT"])
