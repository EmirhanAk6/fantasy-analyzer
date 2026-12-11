"""Yahoo eşleşme sayfasının ("redzone") kullandığı JSON + canlı maç akışı ile haftalık skorlar.

Maç sürerken Yahoo eşleşme sayfası tabloyu HTML'de göndermiyor; sayfa veriyi tarayıcıda şu iki kaynaktan çiziyor:
  1. pub-api .../redzone/nba?league_id=X : eşleşme çiftleri + her takımdaki oyuncuların (aktif, yedek, bırakılan)
     bu haftaki istatistikleri, Yahoo'nun son işlediği güne kadar (lastUpdatedDate).
  2. relay-stream .../nba/plays-{ev sahibi takım}.txt : bugünkü maçların olay akışı (play-by-play).
Haftalık takım toplamı = 1'deki tüm oyuncuların toplamı + bugün aktif slottaki oyuncuların 2'den çıkan istatistikleri.
Oranlar (FG%, FT%, 3PT%, A/T) isabet/deneme toplamlarından hesaplanır.
Sadece içinde bulunulan hafta içindir; geçmiş haftalar yahoo_web (HTML) ile okunur.
"""
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta

import requests

from app.sources import yahoo_web

REDZONE_URL = "https://pub-api.fantasysports.yahoo.com/fantasy/v3/redzone/nba"
PLAYS_URL = "https://relay-stream.sports.yahoo.com/nba/plays-{}.txt"
NBA_TEAM_IDS = range(1, 31)

# Yahoo istatistik ID'si -> eşleşme tablosundaki ad
STAT_NAMES = {
    "0": "GP", "3": "FGA", "4": "FGM", "5": "FG%", "6": "FTA", "7": "FTM", "8": "FT%", "9": "3PTA", "10": "3PTM",
    "11": "3PT%", "12": "PTS", "13": "OREB", "14": "DREB", "15": "REB", "16": "AST", "17": "ST",
    "18": "BLK", "19": "TO", "20": "A/T", "27": "DD", "28": "TD",
}
# Oran kategorileri: (pay, payda)
RATIOS = {"FG%": ("FGM", "FGA"), "FT%": ("FTM", "FTA"), "3PT%": ("3PTM", "3PTA"), "A/T": ("AST", "TO")}
DD_CATS = ("PTS", "REB", "AST", "ST", "BLK")
# Olay akışında bilinen satır tipleri: P periyot, J hava atışı, S şut, R ribaund, E top çalma,
# F faul/kayıp/ihlal, T mola, l son durum
KNOWN_ROWS = set("PJSREFTl")
KNOWN_F_TYPES = {"F", "T", "V"}  # F faul, T top kaybı, V takım ihlali (oyuncu 0)
GAME_DAY_SHIFT = timedelta(hours=3)  # Pasifik saati -> maç günü (gece biten maçlar başladığı güne sayılır)


# ---------- Olay akışı (play-by-play) ----------

def _empty_box():
    return defaultdict(int)


def parse_plays(text):
    """plays-XX.txt içeriği -> (maç günü (date) ya da None, {yahoo_player_id: {istatistik: değer}}).

    Tanınmayan satır/olay tipleri hata vermez, ayrıca döndürülür (kümeye eklenir) ki eksik sayım fark edilsin."""
    day, boxes, unknown = None, defaultdict(_empty_box), set()
    for raw in text.splitlines():
        line = raw.strip()
        if not line:
            continue
        if line.startswith("#"):
            stamp = line[1:].strip()
            if stamp[:4].isdigit():
                try:
                    day = (datetime.strptime(stamp, "%Y-%m-%dT%H:%M:%S%z") - GAME_DAY_SHIFT).date()
                except ValueError:
                    pass
            continue
        f = line.split("|")
        kind = f[0]
        try:
            if kind == "S":
                shooter, assist, block = f[8], f[9], f[10]
                value, made = int(f[13]), int(f[14])
                box = boxes[shooter]
                if value == 1:
                    box["FTA"] += 1
                    box["FTM"] += made
                else:
                    box["FGA"] += 1
                    box["FGM"] += made
                    if value == 3:
                        box["3PTA"] += 1
                        box["3PTM"] += made
                box["PTS"] += value * made
                if assist != "0":
                    boxes[assist]["AST"] += 1
                if block != "0":
                    boxes[block]["BLK"] += 1
            elif kind == "R":
                if f[6] != "0":  # 0 = takım ribaundu
                    boxes[f[6]]["REB"] += 1
                    boxes[f[6]]["OREB" if f[7] == "O" else "DREB"] += 1
            elif kind == "E":  # f[6] topu kaybetti, f[8] çaldı
                boxes[f[6]]["TO"] += 1
                if f[8] != "0":
                    boxes[f[8]]["ST"] += 1
            elif kind == "F":
                if f[5] == "T" and f[8] != "0":
                    boxes[f[8]]["TO"] += 1
                elif f[5] not in KNOWN_F_TYPES or (f[5] == "V" and f[8] != "0"):
                    unknown.add(f"F|{f[5]}|{f[6]}")
            elif kind not in KNOWN_ROWS:
                unknown.add(kind)
        except (IndexError, ValueError):
            unknown.add(f"bozuk satır: {line[:40]}")
    for box in boxes.values():
        tens = sum(1 for c in DD_CATS if box.get(c, 0) >= 10)
        box["DD"] = int(tens >= 2)
        box["TD"] = int(tens >= 3)
    boxes.pop("0", None)
    return day, {pid: dict(b) for pid, b in boxes.items()}, unknown


def _fetch_plays(s, team_id):
    try:
        r = s.get(PLAYS_URL.format(team_id), timeout=15)
        if r.status_code == 404:
            return None
        r.raise_for_status()
        return r.text
    except requests.RequestException as e:
        print(f"⚠️  Canlı maç akışı okunamadı (plays-{team_id}): {e}")
        return None


def todays_boxes(after_day, s=None):
    """after_day'den sonraki günlere ait maçların oyuncu istatistikleri {yahoo_player_id: {...}}."""
    s = s or requests.Session()
    s.headers.setdefault("User-Agent", yahoo_web.UA)
    with ThreadPoolExecutor(max_workers=8) as pool:
        texts = list(pool.map(lambda tid: _fetch_plays(s, tid), NBA_TEAM_IDS))
    out, unknown = {}, set()
    for text in texts:
        if not text:
            continue
        day, boxes, unk = parse_plays(text)
        if day is None or day <= after_day:
            continue
        unknown |= unk
        out.update(boxes)
    if unknown:
        print(f"⚠️  Canlı maç akışında tanınmayan olay tipleri (sayılmadı): {sorted(unknown)}")
    return out


# ---------- Redzone JSON -> haftalık eşleşmeler ----------

def _fmt(cat, value):
    if value is None:
        return "-"
    if cat in RATIOS:
        text = f"{value:.3f}" if cat != "A/T" else f"{value:.2f}"
        return text[1:] if text.startswith("0.") else text
    return str(int(round(value)))


def _team_totals(team, live, inactive):
    totals = defaultdict(float)
    for p in team.get("players") or []:
        for sid, v in (p.get("stats") or {}).items():
            name = STAT_NAMES.get(str(sid))
            if name and name not in RATIOS and isinstance(v, (int, float)):
                totals[name] += v
        if p.get("position") not in inactive:
            for name, v in live.get(str(p.get("id")), {}).items():
                totals[name] += v
    for cat, (num, den) in RATIOS.items():
        totals[cat] = totals[num] / totals[den] if totals.get(den) else None
    return totals


def build_scoreboard(data, live=None):
    """Redzone JSON + bugünkü oyuncu istatistikleri -> yahoo_web.scoreboard ile aynı biçim."""
    service = data["service"]
    league = next(iter(service["leagues"].values()))
    inactive = set(service.get("inactivePositions") or ["BN", "IL", "--"])
    live = live or {}

    cats = []
    for st in league.get("stats") or []:
        if not st.get("displayOnMatchup"):
            continue
        name = STAT_NAMES.get(str(st.get("id")))
        if not name:
            # Sadece gösterilen sütun (ör. MIN) atlanır; puanlanan bir kategori hesaplanamıyorsa
            # eksik skor vermek yerine hata: servis eşleşme sayfasını okumaya geçer
            if st.get("isScoring"):
                raise RuntimeError(f"Puanlanan kategori hesaplanamıyor (Yahoo istatistik ID'si {st.get('id')}).")
            continue
        cats.append(name if st.get("isScoring") else f"{name}*")

    week = str((league.get("weekInfo") or {}).get("week") or "") or None
    teams = league.get("teams") or {}
    matchups = []
    for group in league.get("matchupGroups") or []:
        for pair in group.get("matchups") or []:
            sides = []
            for tid in pair:
                team = teams.get(str(tid))
                if not team:
                    break
                totals = _team_totals(team, live, inactive)
                sides.append({
                    "team_id": str(tid),
                    "name": team.get("name") or str(tid),
                    "stats": {c: _fmt(c.rstrip("*"), totals.get(c.rstrip("*"))) for c in cats},
                })
            if len(sides) != 2:
                continue
            m = yahoo_web.build_matchup(cats, sides)
            m["week"], m["status"] = week, None
            matchups.append(m)
    return {"week": week, "matchups": matchups, "last_updated": league.get("lastUpdatedDate")}


def fetch(league_id, s=None):
    s = s or yahoo_web.session()
    r = s.get(REDZONE_URL, params={"league_id": league_id, "format": "json"}, timeout=20)
    if r.status_code in (401, 403):
        raise yahoo_web.LoginRequired("Yahoo oturumu kapanmış. 'python -m app.sources.yahoo_bot --login' ile yeniden giriş yapın.")
    r.raise_for_status()
    return r.json()


def scoreboard(league_id):
    """İçinde bulunulan haftanın eşleşmeleri (maç sürerken de çalışır). Hata olursa exception fırlatır."""
    league_id = str(league_id).strip()
    if not league_id.isdigit():
        raise ValueError("Lig ID sadece rakamlardan oluşmalı.")
    s = yahoo_web.session()
    data = fetch(league_id, s)
    league = next(iter(data["service"]["leagues"].values()))
    after = datetime.strptime(league["lastUpdatedDate"], "%Y-%m-%d").date()
    out = build_scoreboard(data, todays_boxes(after))
    if not out["matchups"]:
        raise RuntimeError("Redzone verisinde eşleşme yok.")
    out.update(league_id=league_id, source="yahoo_redzone")
    return out
