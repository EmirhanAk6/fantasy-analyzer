"""Sakatlık raporu (önbellekli) ve kalan sezona etkisi."""
import time
from datetime import date

import pandas as pd

from app.config import (
    DEFAULT_DTD_GAMES,
    DEFAULT_OUT_DAYS,
    INJURY_CACHE_SECONDS,
    INJURY_RETRY_SECONDS,
)
from app.services.names import norm
from app.services.season import season_end_date
from app.sources import espn

INJ_COLS = ["INJ_STATUS", "INJ_TYPE", "INJ_RETURN", "INJ_NOTE", "INJ_DATE"]
_state = {"time": 0, "data": {}, "error": None}


def injury_error():
    """Son ESPN hatası (yoksa None)."""
    return _state["error"]


def fetch_injuries():
    """{norm(isim): {...}}. Hata olursa eldeki eski veri döner (panel yine çalışır)."""
    if time.time() - _state["time"] < INJURY_CACHE_SECONDS:
        return _state["data"]
    try:
        report = espn.fetch_injury_report()
    except Exception as e:
        # Bir sonraki denemeyi INJURY_RETRY_SECONDS sonra yap, eski veriyi koru
        _state.update(time=time.time() - INJURY_CACHE_SECONDS + INJURY_RETRY_SECONDS, error=str(e))
        return _state["data"]
    data = {norm(name): info for name, info in report.items()}
    _state.update(time=time.time(), data=data, error=None)
    return data


def apply_injuries(df):
    """Sakatlık sütunlarını ekler ve kaçırılacak maçları (GP_MISSED_INJ) tahmin eder."""
    injuries = fetch_injuries()
    keys = df["PLAYER_NAME"].map(norm)
    for col in INJ_COLS:
        # object dtype: pandas 3'te str sütunlarında None -> NaN dönüşmesin
        df[col] = pd.Series([injuries.get(k, {}).get(col) for k in keys], index=df.index, dtype=object)
    df["INJ_STATUS"] = df["INJ_STATUS"].fillna("")

    today = date.today()
    days_left = max((season_end_date() - today).days, 1)
    # Takımın günlük maç hızı: kalan maç / kalan gün (~0.45)
    games_per_day = df["GP_REMAINING"] / days_left

    missed = []
    for status, ret, rate, rem in zip(df["INJ_STATUS"], df["INJ_RETURN"], games_per_day, df["GP_REMAINING"]):
        if not status:
            missed.append(0.0)
            continue
        if status == "Out For Season":
            missed.append(float(rem))
            continue
        days = None
        if isinstance(ret, str) and ret:
            try:
                days = max((date.fromisoformat(ret[:10]) - today).days, 0)
            except ValueError:
                days = None
        if days is not None:
            m = days * rate
        elif status.lower().startswith("out"):
            m = DEFAULT_OUT_DAYS * rate
        else:
            m = DEFAULT_DTD_GAMES
        missed.append(float(min(m, rem)))
    df["GP_MISSED_INJ"] = pd.Series(missed, index=df.index).round(1)
    return df
