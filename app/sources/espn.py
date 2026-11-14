"""ESPN herkese açık sakatlık raporu."""
import re

import requests

from app.config import ESPN_INJURIES_URL

SEASON_ENDING_RE = re.compile(r"(rest of the|remainder of the|for the) season|season-ending", re.I)


def fetch_injury_report():
    """{oyuncu adı: {INJ_STATUS, INJ_TYPE, INJ_RETURN, INJ_NOTE, INJ_DATE}} döndürür. Hata olursa exception fırlatır."""
    r = requests.get(ESPN_INJURIES_URL, timeout=15, headers={"User-Agent": "Mozilla/5.0"})
    r.raise_for_status()
    out = {}
    for team in r.json().get("injuries", []):
        for inj in team.get("injuries", []):
            name = (inj.get("athlete") or {}).get("displayName")
            if not name:
                continue
            details = inj.get("details") or {}
            comment = f"{inj.get('shortComment') or ''} {inj.get('longComment') or ''}"
            status = inj.get("status") or ""
            if SEASON_ENDING_RE.search(comment) or "season" in status.lower():
                status = "Out For Season"
            out[name] = {
                "INJ_STATUS": status,
                "INJ_TYPE": details.get("type") or "",
                "INJ_RETURN": details.get("returnDate"),
                "INJ_NOTE": (inj.get("shortComment") or "").strip(),
                "INJ_DATE": (inj.get("date") or "")[:10],
            }
    return out
