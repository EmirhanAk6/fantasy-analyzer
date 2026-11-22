"""NBA sezonu hesapları."""
from datetime import date, datetime

from app.config import SEASON_END_MONTH_DAY


def current_season(now=None):
    """Bulunduğumuz tarihe göre sezon ('2026-27'). NBA sezonu Ekim'de başlar."""
    now = now or datetime.now()
    if now.month >= 10:
        return f"{now.year}-{str(now.year + 1)[2:]}"
    return f"{now.year - 1}-{str(now.year)[2:]}"


def previous_season(season=None):
    """'2026-27' -> '2025-26'."""
    start = int((season or current_season())[:4]) - 1
    return f"{start}-{str(start + 1)[2:]}"


def season_start_date():
    """Sezonun kayıtlarının sayıldığı başlangıç (1 Ekim)."""
    return date(int(current_season()[:4]), 10, 1)


def season_end_date():
    start_year = int(current_season()[:4])
    return date(start_year + 1, *SEASON_END_MONTH_DAY)
