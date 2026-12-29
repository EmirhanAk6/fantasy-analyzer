"""Oyuncu tablosu: istatistikler, Z-skorlar, kalan sezon (ROS) tahmini, form, sakatlık."""
import threading
from datetime import date, datetime, timedelta

import numpy as np
import pandas as pd

from app.config import (
    BASE_COLS,
    CATS,
    COUNTING_ALL,
    EXPECTED_MIN_GAMES,
    LOWER_IS_BETTER,
    PREV_SEASON_CACHE_SECONDS,
    RATIO_CATS,
    RAW_COLS,
    FORM_DAYS,
    FORM_FULL_GAMES,
    FORM_WEIGHT,
    MIN_MINUTES,
    SEASON_GAMES,
    STATS_CACHE_SECONDS,
    TOTAL_COLS,
)
from app.db import queries
from app.db import session as db
from app.services import positions, public
from app.services.availability import apply_history_availability
from app.services.cache import TTLCache
from app.services.injuries import apply_injuries
from app.services.names import norm, short_key
from app.services.season import current_season, previous_season, season_end_date, season_start_date
from app.sources import nba_stats

_cache = TTLCache(STATS_CACHE_SECONDS)
_prev_cache = TTLCache(PREV_SEASON_CACHE_SECONDS)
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
    # NBA kadro listesi: pozisyonlar + bu sezon henüz oynamamış oyuncular (uzun sakatlar, çaylaklar)
    try:
        index = nba_stats.player_index(season)
    except Exception as e:
        print(f"NBA oyuncu listesi alınamadı (pozisyonlar '-', oynamamış oyuncular eklenmedi): {e}")
        index = None
    df = add_unplayed(df, index)
    # Double/triple-double sayıları maç başı modda da toplam gelebilir: maç başı değeri toplamdan hesaplanır
    dd = totals[["PLAYER_ID", "DD2", "TD3"]].rename(columns={"DD2": "_DD2", "TD3": "_TD3"})
    df = df.merge(dd, on="PLAYER_ID", how="left")
    gp = df["GP"].replace(0, float("nan"))
    for c in ("DD2", "TD3"):
        df[c] = (df[f"_{c}"].fillna(0) / gp).fillna(0).round(2)
    df = df.drop(columns=["_DD2", "_TD3"])
    df["ATO"] = (df["AST"] / df["TOV"].replace(0, float("nan"))).round(2)
    # NBA pozisyonları (G, F, C, G-F ...): Yahoo'da bulunamayan oyuncular için yedek; kaynak hata verirse "-" kalır
    if index is not None:
        nba_pos = index[["PLAYER_ID", "POSITION"]].drop_duplicates("PLAYER_ID")
        df = df.merge(nba_pos, on="PLAYER_ID", how="left")
        df["POSITION"] = df["POSITION"].fillna("-").replace("", "-")
    else:
        df["POSITION"] = "-"
    # Yahoo'daki uygunluk (PG,SG ...) varsa onun yerine geçer
    df["POSITION"] = positions.apply(df["PLAYER_NAME"], df["POSITION"])

    # --- Şu ana kadarki toplamlar ---
    totals = totals[["PLAYER_ID"] + TOTAL_COLS].rename(columns={c: f"{c}_TOT" for c in TOTAL_COLS})
    df = df.merge(totals, on="PLAYER_ID", how="left")

    # --- Beklenen ortalama: bu sezon az maçı olanlar geçen sezonla harmanlanır ---
    df, season_pg = apply_expected(df, _previous_totals(season))

    # --- Kalan sezon tahmini ---
    # Kalan maç = 82 - oyuncunun NBA takımının oynadığı maç
    # Beklenen maç = (kalan maç - sakatlıkla kaçacak maç) x oynama oranı
    team_gp = dict(zip(team_stats["TEAM_ID"], team_stats["GP"]))
    df["TEAM_GP"] = df["TEAM_ID"].map(team_gp).fillna(df["GP"])
    remaining = (SEASON_GAMES - df["TEAM_GP"]).clip(lower=0)
    df["GP_REMAINING"] = remaining.astype(int)
    # Sakatlık: dönüş tarihine kadar kaçırılacak maçlar düşülür
    df = apply_injuries(df)
    # Oynama oranı: son 2 sezon + bu sezonun maç kayıtlarından (availability.py); alınamazsa eski yöntem
    hist = None
    try:
        hist = apply_history_availability(df.copy(), season)
    except Exception as e:
        print(f"Oynama oranı geçmişten hesaplanamadı, yedek yöntem kullanılıyor: {e}")
    if hist is not None:
        df = hist
    else:
        df = apply_availability(df, _injury_out_days())
        df["GP_ROS"] = ((remaining - df["GP_MISSED_INJ"]).clip(lower=0) * df["AVAILABILITY"]).round(1)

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
        base_pg = season_pg[c]  # beklenen maç başı (5+ maçlıda bu sezon)
        form_pg = df[f"{c}_L15T"] / gp15
        new[f"{c}_L15"] = form_pg.fillna(0).round(1)
        blended = (1 - df["FORM_W"]) * base_pg + df["FORM_W"] * form_pg.fillna(base_pg)
        new[f"{c}_ROS"] = (blended * df["GP_ROS"]).fillna(0).round(1)
    df = _add(df.drop(columns=[f"{c}_L15T" for c in TOTAL_COLS]), new)

    # Oran kategorilerinin son 15 gün değeri (FG%, FT%, 3PT%, A/T)
    new = {}
    for cat, (made, att) in RATIO_CATS.items():
        digits = 2 if cat == "ATO" else 3
        new[f"{cat}_L15"] = (df[f"{made}_L15"] / df[f"{att}_L15"].replace(0, float("nan"))).fillna(0).round(digits)
    df = _add(df, new)

    # Ortalama/standart sapma sadece bu sezon oynamış 15+ dakikalık havuzdan,
    # ama skorlar herkese uygulanır (kadrodaki yedekler de değer alsın diye).
    # Hiç oynamamışlar (GP 0, geçen sezon değerleriyle) havuza girmez: lig ortalamasını bu sezonun oyuncuları belirler.
    # Oranlar hacim ağırlıklı: impact = pay − payda × lig oranı (az şut atıp yüksek yüzde tutturan şişmesin)
    pool = df[(df["MIN"] >= MIN_MINUTES) & (df["GP"] > 0)]
    league_ratio = {cat: pool[made].sum() / pool[att].sum() for cat, (made, att) in RATIO_CATS.items()}
    df = _add(df, {f"{cat}_IMPACT": df[made] - df[att] * league_ratio[cat] for cat, (made, att) in RATIO_CATS.items()})
    pool = df[(df["MIN"] >= MIN_MINUTES) & (df["GP"] > 0)]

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


def add_unplayed(df, index):
    """Bu sezon henüz maç oynamamış NBA kadro oyuncularını (uzun süreli sakatlar, forma giymemiş çaylaklar) GP 0 ve
    sıfır istatistikle ekler; NBA istatistik listesi sadece maç oynamışları verdiği için kadrolarda eşleşmiyorlardı.
    Geçen sezon oynamış olanların ortalaması sonra apply_expected ile tamamen geçen sezondan gelir (w = 0).
    index: nba_stats.player_index() (PLAYER_ID, PLAYER_NAME, TEAM_ID, TEAM_ABBREVIATION). None/boşsa df aynen döner."""
    if index is None or index.empty:
        return df
    missing = index[~index["PLAYER_ID"].isin(df["PLAYER_ID"])].drop_duplicates("PLAYER_ID")
    if missing.empty:
        return df
    rows = missing[["PLAYER_ID", "PLAYER_NAME", "TEAM_ID", "TEAM_ABBREVIATION"]].reset_index(drop=True)
    zeros = {c: 0.0 for c in BASE_COLS if c not in rows}
    rows = pd.concat([rows, pd.DataFrame(zeros, index=rows.index)], axis=1)
    rows["GP"] = 0
    return pd.concat([df, rows[df.columns]], ignore_index=True)


def _previous_totals(season):
    """Geçen sezonun toplamları (PLAYER_ID, GP, TOTAL_COLS). Hata olursa boş tablo: harman yapılmaz."""
    prev = previous_season(season)
    cached = _prev_cache.get(prev)
    if cached is not None:
        return cached.copy()
    try:
        df = nba_stats.player_stats(prev, "Totals")[["PLAYER_ID", "GP"] + TOTAL_COLS]
    except Exception as e:
        print(f"Geçen sezon ({prev}) istatistikleri alınamadı: {e}")
        return pd.DataFrame(columns=["PLAYER_ID", "GP"] + TOTAL_COLS)
    _prev_cache.set(df, prev)
    return df.copy()


def apply_expected(df, prev):
    """Beklenen ortalama: bu sezon EXPECTED_MIN_GAMES'ten az maçı olup geçen sezon oynamış oyuncularda
    maç başı değerler = w·bu sezon + (1−w)·geçen sezon, w = (GP / EXPECTED_MIN_GAMES)².
    Oranlar (FG%, FT%, 3PT%, A/T) harmanlanmış isabet/denemeden. Harmanlananlarda ham değerler <SÜTUN>_RAW'da.
    df'de {c}_TOT sütunları olmalı. (df, {c: beklenen maç başı Series}) döner (ROS bunu kullanır)."""
    prev = prev.rename(columns={"GP": "PREV_GP", **{c: f"_{c}_PREV" for c in TOTAL_COLS}})
    df = df.merge(prev, on="PLAYER_ID", how="left")
    df["PREV_GP"] = df["PREV_GP"].fillna(0).astype(int)
    gp = df["GP"].replace(0, float("nan"))
    prev_gp = df["PREV_GP"].replace(0, float("nan"))
    use = (df["GP"] < EXPECTED_MIN_GAMES) & (df["PREV_GP"] > 0)
    w = ((df["GP"] / EXPECTED_MIN_GAMES).clip(upper=1) ** 2).where(use, 1.0)
    df["EXP_W"] = w.round(2)

    season_pg, new = {}, {}
    for c in TOTAL_COLS:
        cur = (df[f"{c}_TOT"].fillna(0) / gp).fillna(0)
        prv = (df[f"_{c}_PREV"].fillna(0) / prev_gp).fillna(0)
        season_pg[c] = cur.where(~use, w * cur + (1 - w) * prv)
    raw = {f"{c}_RAW": df[c].where(use) for c in RAW_COLS}
    for c in TOTAL_COLS:
        new[c] = df[c].where(~use, season_pg[c].round(1 if c == "MIN" else 2))
    for cat, (made, att) in RATIO_CATS.items():
        ratio = (season_pg[made] / season_pg[att].replace(0, float("nan"))).fillna(0).round(2 if cat == "ATO" else 3)
        new[cat] = df[cat].where(~use, ratio)
    df = _add(df.drop(columns=[f"_{c}_PREV" for c in TOTAL_COLS]), {**new, **raw})
    return df, season_pg


def _injury_out_days():
    """{norm(isim): bu sezon raporda Out görünen gün}. Veritabanı yoksa / hata olursa None (kayıt yok)."""
    if not db.enabled():
        return None
    try:
        days = queries.injury_out_days(season_start_date())
    except Exception as e:
        print(f"Sakatlık geçmişi okunamadı: {e}")
        return None
    out = {}
    for name, n in days.items():
        k = norm(name)
        out[k] = out.get(k, 0) + n
    return out


def apply_availability(df, out_days):
    """Oynama oranı (AVAILABILITY): sakatlıkla kaçırılan maçlar sayılmaz.
    oran = GP / (takım maçı − sakatlıkla kaçırılan); kaçırılan = Out görünen gün × takımın günlük maç hızı.
    Şu an sakat ya da sakatlık kaydı olan oyuncuda oran en az geçen sezonun oranı (PREV_GP / 82):
    kayıtlar eksik olabildiği için (sezon başı / sunucu kapalı günler) kaçırılan maç az sayılabilir.
    df'de GP, TEAM_GP, GP_REMAINING, INJ_STATUS, PREV_GP olmalı."""
    days_left = max((season_end_date() - date.today()).days, 1)
    games_per_day = df["GP_REMAINING"] / days_left
    keys = df["PLAYER_NAME"].map(norm)
    out = keys.map(out_days or {})
    has_record = out.notna() & (out > 0)
    missed = (out.fillna(0) * games_per_day).clip(upper=(df["TEAM_GP"] - df["GP"]).clip(lower=0))
    df["GP_MISSED_PAST"] = missed.round(1)
    healthy = (df["TEAM_GP"] - missed).replace(0, float("nan"))
    rate = (df["GP"] / healthy).clip(upper=1).fillna(0)
    prev_gp = df["PREV_GP"] if "PREV_GP" in df else pd.Series(0, index=df.index)
    # Sakatlık geçmişi eksik olabilir (kayıt sadece sunucu açıkken alınır, sezon başı olmayabilir):
    # şu an sakat ya da kaydı olan oyuncuda oran, geçen sezonun oranından düşük olmaz.
    prev_rate = (prev_gp / SEASON_GAMES).clip(upper=1)
    injured = (has_record | (df["INJ_STATUS"] != "")) & (prev_gp > 0)
    rate = rate.where(~injured, np.maximum(rate, prev_rate))
    df["AVAILABILITY"] = rate.round(3)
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
    """FANTASY_TEAM ve ON_IL (Yahoo'da IL yerinde duruyor mu; serbest oyuncuda ve
    ligde hiç IL yeri okunamadıysa None) sütunlarını ekler; NBA verisinde bulunamayan kadro oyuncularını da döndürür."""
    owner = {norm(p): team for team, info in rosters.items() for p in info["players"]}
    df["FANTASY_TEAM"] = [
        owner.get(n) or owner.get(s) or "Free Agent" for n, s in zip(df["NORM"], df["SHORT"])
    ]
    on_il = {norm(p) for info in rosters.values() for p in info.get("il") or []}
    df["ON_IL"] = pd.Series([
        (n in on_il or s in on_il) if on_il and t != "Free Agent" else None
        for n, s, t in zip(df["NORM"], df["SHORT"], df["FANTASY_TEAM"])
    ], index=df.index, dtype=object)
    known = set(df["NORM"]) | set(df["SHORT"])
    unmatched = [
        f"{p} ({team})"
        for team, info in rosters.items()
        for p in info["players"]
        if norm(p) not in known
    ]
    return df, unmatched


def player_rows(df, min_minutes=MIN_MINUTES):
    """Panelde listelenecek oyuncular: bu sezon oynamış ve dakika sınırını geçenler + bir fantazi takımda olanlar
    (TOTAL_Z'ye göre sıralı). Bu sezon hiç oynamamış serbest oyuncular (GP 0) listelenmez."""
    active = df[((df["MIN"] >= min_minutes) & (df["GP"] > 0)) | (df["FANTASY_TEAM"] != "Free Agent")]
    active = active.sort_values("TOTAL_Z", ascending=False).copy()
    active["TOTAL_Z"] = active["TOTAL_Z"].round(2)
    return active.drop(columns=["NORM", "SHORT"])
