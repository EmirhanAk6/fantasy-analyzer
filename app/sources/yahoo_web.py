"""Yahoo Fantasy sayfalarını giriş çerezleriyle okur (API onayı gerekmez).

Çerezler 'python -m app.sources.yahoo_bot --login' çalıştırıldığında yahoo_cookies.json'a kaydedilir.
Ayrıştırma sınıf adlarına değil içeriğe dayanır: kategori başlıklarını
(PTS, REB, FG% ...) içeren tabloyu bulur, takım linkli satırları okur.
"""
import json
import re
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from zoneinfo import ZoneInfo

import requests
from bs4 import BeautifulSoup

from app.config import DEBUG_MATCHUP_FILE as DEBUG_FILE, YAHOO_COOKIE_FILE as COOKIE_FILE

BASE = "https://basketball.fantasysports.yahoo.com"
UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/124.0 Safari/537.36")

KNOWN_CATS = {
    "FG%", "FT%", "3PTM", "3PM", "3PT", "PTS", "REB", "AST", "ST", "STL", "BLK", "TO", "TOV",
    "OREB", "DREB", "DD", "TD", "A/T", "FGM", "FTM", "3PT%", "FGM/A", "FTM/A", "3PTM/A",
}
LOWER_IS_BETTER = {"TO", "TOV"}
RECORD_RE = re.compile(r"^\d+-\d+(-\d+)?$")


class LoginRequired(Exception):
    pass


class NotFound(requests.HTTPError):
    """Yahoo sayfası 404 döndü (ör. lig yok, bu sezona ait değil ya da görülemiyor)."""


def _clean(text):
    return re.sub(r"\s+", " ", text or "").strip()


def _cat_name(text):
    return _clean(text).replace("*", "").upper()


def is_display_only(cat):
    return "M/A" in cat or cat.endswith("*")


def session():
    if not COOKIE_FILE.exists():
        raise LoginRequired("yahoo_cookies.json yok. Önce 'python -m app.sources.yahoo_bot --login' çalıştırıp giriş yapın.")
    s = requests.Session()
    s.headers["User-Agent"] = UA
    for c in json.loads(COOKIE_FILE.read_text(encoding="utf-8")):
        s.cookies.set(c["name"], c["value"], domain=c.get("domain"), path=c.get("path", "/"))
    return s


def get_html(s, url):
    r = s.get(url, timeout=20)
    if "login.yahoo.com" in r.url or r.status_code in (401, 403):
        raise LoginRequired("Yahoo oturumu kapanmış. 'python -m app.sources.yahoo_bot --login' ile yeniden giriş yapın.")
    if r.status_code == 404:
        raise NotFound(f"404 Not Found: {url}", response=r)
    r.raise_for_status()
    return r.text


# Yahoo sayfalarında takım linkinin metni bazen takım adı değil, genel bir etikettir (menüdeki "My Team").
GENERIC_TEAM_TEXTS = {"my team", "my teams", "team", "view team", "go to team", "roster", "takımım", "takım"}


def is_generic_team_text(text):
    return _clean(text).lower() in GENERIC_TEAM_TEXTS


def parse_teams(html, league_id):
    """Lig ana sayfasından {team_id: {name, rank, record}}.

    Menüdeki "My Team" linki de giriş yapanın takımına gider; genel etiket sadece gerçek ad sayfada yoksa kalır
    (`fix_generic_names` tamamlar)."""
    soup = BeautifulSoup(html, "html.parser")
    team_link_re = re.compile(rf"/nba/{league_id}/(\d+)/?$")
    teams, generic = {}, {}
    for a in soup.find_all("a", href=True):
        m = team_link_re.search(a["href"].split("?")[0])
        name = _clean(a.get_text())
        if not m or not name or m.group(1) in teams:
            continue
        if is_generic_team_text(name):
            generic.setdefault(m.group(1), {"name": name, "rank": None, "record": None})
            continue
        info = {"name": name, "rank": None, "record": None}
        row = a.find_parent("tr")
        if row:
            cells = [td.get_text(" ", strip=True) for td in row.find_all("td")]
            if cells:
                rank = re.match(r"\d+", cells[0])
                info["rank"] = int(rank.group()) if rank else None
            info["record"] = next((c for c in cells if RECORD_RE.match(c)), None)
        teams[m.group(1)] = info
    for tid, info in generic.items():
        teams.setdefault(tid, info)
    return teams


def fix_generic_names(s, league_id, teams):
    """Adı genel etiket ("My Team") kalan takımların gerçek adını redzone verisinden yazar; alınamazsa dokunmaz."""
    missing = [tid for tid, info in teams.items() if is_generic_team_text(info["name"])]
    if not missing:
        return teams
    from app.sources import yahoo_redzone  # döngüsel içe aktarma olmasın

    try:
        league = next(iter(yahoo_redzone.fetch(league_id, s)["service"]["leagues"].values()))
        real = {str(tid): _clean(t.get("name")) for tid, t in (league.get("teams") or {}).items()}
        for tid in missing:
            teams[tid]["name"] = real.get(tid) or teams[tid]["name"]
    except Exception as e:
        print(f"⚠️  Lig {league_id} takım adı redzone'dan alınamadı: {e}")
    return teams


def league_teams(html, league_id):
    """{team_id: takım adı}"""
    return {tid: info["name"] for tid, info in parse_teams(html, league_id).items()}


def parse_players(html):
    """Takım sayfasından oyuncu adları."""
    soup = BeautifulSoup(html, "html.parser")
    players = []
    for link in soup.select("table a.name"):
        p = _clean(link.get_text())
        if p and p not in players:
            players.append(p)
    return players


IL_SLOT_RE = re.compile(r"^I[LR]\+?$", re.I)


def parse_il(html):
    """Takım sayfasında IL / IL+ / IR yerinde duran oyuncular. Yer etiketi oyuncu satırının ilk hücrelerindedir;
    etiket okunamazsa boş liste (o zaman sakatlar sadece sakatlık raporuna göre değerlendirilir)."""
    soup = BeautifulSoup(html, "html.parser")
    out = []
    for link in soup.select("table a.name"):
        name, row = _clean(link.get_text()), link.find_parent("tr")
        if not name or name in out or row is None:
            continue
        for cell in row.find_all(["td", "th"])[:2]:
            label = cell.find(attrs={"data-pos": True})
            texts = [_clean(cell.get_text()), label["data-pos"] if label else ""]
            if any(IL_SLOT_RE.match(t) for t in texts):
                out.append(name)
                break
    return out


def parse_my_leagues(html):
    """Yahoo NBA ana sayfasından hesabın ligleri: [{id, name, my_team_id, my_team_name}].

    Takım adı genel bir etiketse ("My Team") boş bırakılır; `my_leagues` lig sayfasından tamamlar."""
    soup = BeautifulSoup(html, "html.parser")
    leagues = {}
    for a in soup.find_all("a", href=True):
        href = a["href"].split("?")[0].split("#")[0]
        m = re.search(r"/nba/(\d+)(?:/(\d+))?/?$", href)
        name = _clean(a.get_text())
        if not m:
            continue
        lid, tid = m.group(1), m.group(2)
        entry = leagues.setdefault(lid, {"id": lid, "name": None, "my_team_id": None, "my_team_name": None})
        if tid:
            if not entry["my_team_id"]:
                entry["my_team_id"] = tid
            if tid == entry["my_team_id"] and name and not entry["my_team_name"] and not is_generic_team_text(name):
                entry["my_team_name"] = name
        elif name and not entry["name"]:
            entry["name"] = name
    out = []
    for e in leagues.values():
        if not e["name"] and not e["my_team_id"]:
            continue
        e["name"] = e["name"] or f"Lig {e['id']}"
        out.append(e)
    return out


def _fill_team_name(s, entry):
    """Takım adı ana sayfada yoksa lig sayfasındaki takım listesinden alınır."""
    try:
        html = get_html(s, f"{BASE}/nba/{entry['id']}")
        tid = entry["my_team_id"]
        own = {tid: parse_teams(html, entry["id"]).get(tid) or {"name": "My Team"}}
        name = fix_generic_names(s, entry["id"], own)[tid]["name"]
        if name and not is_generic_team_text(name):
            entry["my_team_name"] = name
        if entry["name"] == f"Lig {entry['id']}":
            entry["name"] = parse_league_name(html) or entry["name"]
    except Exception as e:
        print(f"Lig {entry['id']} takım adı okunamadı: {e}")


def my_leagues():
    s = session()
    leagues = parse_my_leagues(get_html(s, f"{BASE}/nba"))
    missing = [e for e in leagues if e["my_team_id"] and not e["my_team_name"]]
    if missing:
        with ThreadPoolExecutor(max_workers=6) as pool:
            list(pool.map(lambda e: _fill_team_name(s, e), missing))
    return leagues


def parse_league_name(html):
    """Lig ana sayfasının başlığından lig adı (ör. "DÜZGÜN LİG | Yahoo Fantasy Basketball"); bulunamazsa None."""
    soup = BeautifulSoup(html, "html.parser")
    title = _clean(soup.title.get_text()) if soup.title else ""
    name = _clean(re.split(r"\s[|\-–]\s", title)[0]) if title else ""
    return None if not name or "yahoo" in name.lower() else name


def league_exists(league_id):
    """Lig sayfası açılıyor mu? 404 → False. Giriş ve ağ hataları exception olarak kalır (sonuç bilinmiyor)."""
    try:
        get_html(session(), f"{BASE}/nba/{league_id}")
    except NotFound:
        return False
    return True


SLOT_RE = re.compile(r"^(PG|SG|G|SF|PF|F|C|UTIL|BN|IL\+?|IR\+?|NA)$", re.I)


def _setting_value(soup, label):
    """Ayarlar tablosunda etiketi (ör. "Roster Positions") verilen satırın değeri ya da None."""
    want = label.lower()
    for row in soup.find_all(["tr", "li", "div"]):
        cells = row.find_all(["th", "td", "dt", "dd"], recursive=False)
        if len(cells) >= 2 and _clean(cells[0].get_text()).rstrip(":").lower() == want:
            return _clean(cells[1].get_text(" "))
    for tag in soup.find_all(string=re.compile(rf"^\s*{re.escape(label)}\s*:?\s*$", re.I)):
        cell = tag.find_parent(["th", "td", "dt"])
        nxt = cell.find_next_sibling(["td", "dd"]) if cell else None
        if nxt:
            return _clean(nxt.get_text(" "))
    return None


SLOT_TOKEN = r"(?:PG|SG|SF|PF|UTIL|BN|IL\+?|IR\+?|NA|G|F|C)"
# Sayfa düzeni değişirse yedek: düz metinde "Roster Positions" ardından gelen yer listesi
ROSTER_TEXT_RE = re.compile(rf"Roster\s+Positions\s*:?\s*({SLOT_TOKEN}(?:\s*,\s*{SLOT_TOKEN})*)(?![A-Za-z+])", re.I)
IL_STATUS_TEXT_RE = re.compile(r"IL[-\s]?eligible\s+statuses\s*:?\s*([^\n|]+)", re.I)


def _positions(raw):
    positions = [p.strip() for p in re.split(r"[,\s]+", raw or "") if p.strip()]
    return positions if positions and all(SLOT_RE.match(p) for p in positions) else None


def parse_roster_settings(html):
    """Lig ayarları sayfasından kadro yerleri: {positions: [PG, SG, ..., BN, IL], il_statuses: [...]}; bulunamazsa None.
    Önce ayar tablosu (etiket hücresi + değer hücresi), olmazsa sayfanın düz metni."""
    soup = BeautifulSoup(html, "html.parser")
    positions = _positions(_setting_value(soup, "Roster Positions"))
    statuses = _setting_value(soup, "IL-eligible statuses") or _setting_value(soup, "IL Eligible Statuses") or ""
    if not positions or not statuses:
        text = soup.get_text("\n")
        if not positions:
            m = ROSTER_TEXT_RE.search(re.sub(r"[ \t\xa0]+", " ", text))
            positions = _positions(m.group(1)) if m else None
        if not statuses:
            m = IL_STATUS_TEXT_RE.search(text)
            statuses = m.group(1).strip() if m else ""
    if not positions:
        return None
    return {"positions": positions, "il_statuses": [s.strip() for s in statuses.split(",") if s.strip()]}


def league_roster_settings(league_id):
    """Ligin kadro yerleri (ayarlar sayfasından); bulunamazsa None (sayfa hata ayıklama için DEBUG_FILE'a yazılır)."""
    html = get_html(session(), f"{BASE}/nba/{league_id}/settings")
    out = parse_roster_settings(html)
    if out is None:
        DEBUG_FILE.write_text(html, encoding="utf-8")
        print(f"⚠️  Lig {league_id} ayar sayfasında kadro yerleri bulunamadı; sayfa {DEBUG_FILE.name} dosyasına yazıldı.")
    return out


def league_name(league_id):
    """Hesabın üyesi olmadığı ligler için lig adı (lig sayfasından)."""
    return parse_league_name(get_html(session(), f"{BASE}/nba/{league_id}"))


def league_rosters(league_id):
    """Ligin tüm takımları: {takım adı: {team_id, rank, record, players, il}} (il: IL yerinde duranlar)."""
    league_id = str(league_id).strip()
    if not league_id.isdigit():
        raise ValueError("Lig ID sadece rakamlardan oluşmalı.")
    s = session()
    html = get_html(s, f"{BASE}/nba/{league_id}")
    teams = parse_teams(html, league_id)
    if not teams:
        DEBUG_FILE.write_text(html, encoding="utf-8")
        raise RuntimeError(
            f"Ligde takım bulunamadı. Lig ID doğru mu, hesabın bu ligde mi? (sayfa {DEBUG_FILE} dosyasına kaydedildi)"
        )
    fix_generic_names(s, league_id, teams)

    def fetch(tid):
        try:
            page = get_html(s, f"{BASE}/nba/{league_id}/{tid}")
            return tid, (parse_players(page), parse_il(page))
        except requests.RequestException:
            return tid, ([], [])

    with ThreadPoolExecutor(max_workers=6) as pool:
        players = dict(pool.map(fetch, teams))

    return {
        info["name"]: {
            "team_id": int(tid),
            "rank": info["rank"],
            "record": info["record"],
            "players": players[tid][0],
            "il": players[tid][1],
        }
        for tid, info in sorted(teams.items(), key=lambda x: int(x[0]))
    }


PLAYERS_PER_PAGE = 25
MAX_PLAYER_PAGES = 40
PLAYER_PAGE_BATCH = 5  # aynı anda okunan sayfa
MIN_POSITION_PLAYERS = 200  # bundan az oyuncu okunduysa liste eksiktir
PLAYER_LINK_RE = re.compile(r"/nba/players/\d+/?$")
# Oyuncu hücresindeki "OKC - PG,SG,SF" metni
ELIGIBLE_RE = re.compile(r"\b[A-Z]{2,4}\s+-\s+((?:PG|SG|SF|PF|C)(?:\s*,\s*(?:PG|SG|SF|PF|C))*)(?![A-Za-z])", re.I)


def parse_positions(html):
    """Oyuncu listesi sayfasından ([(oyuncu adı, "PG,SG")], sayfadaki oyuncu sayısı). Pozisyonu okunamayan listeye girmez."""
    soup = BeautifulSoup(html, "html.parser")
    out, seen = [], set()
    for a in soup.find_all("a", href=PLAYER_LINK_RE):
        name, cell = _clean(a.get_text()), a.find_parent("td")
        if not name or cell is None or a["href"] in seen:
            continue
        seen.add(a["href"])
        m = ELIGIBLE_RE.search(_clean(cell.get_text(" ")))
        if m:
            out.append((name, re.sub(r"\s+", "", m.group(1)).upper()))
    return out, len(seen)


def player_positions(league_id):
    """Yahoo'daki bütün oyuncuların oynayabildiği pozisyonlar: [(ad, "PG,SG")]. Pozisyonlar liglerden bağımsızdır;
    liste herhangi bir ligin oyuncu sayfasından okunur (sayfa başına 25, `count` = başlangıç sırası)."""
    s = session()

    def fetch(page):
        return parse_positions(get_html(s, f"{BASE}/nba/{league_id}/players?status=ALL&pos=P&count={page * PLAYERS_PER_PAGE}"))

    out = []
    with ThreadPoolExecutor(max_workers=PLAYER_PAGE_BATCH) as pool:
        for start in range(0, MAX_PLAYER_PAGES, PLAYER_PAGE_BATCH):
            pages = list(pool.map(fetch, range(start, start + PLAYER_PAGE_BATCH)))
            out += [p for found, _ in pages for p in found]
            if any(n < PLAYERS_PER_PAGE for _, n in pages):
                break
    if len(out) < MIN_POSITION_PLAYERS:
        raise RuntimeError(f"Yahoo oyuncu listesinden sadece {len(out)} pozisyon okunabildi (sayfa düzeni değişmiş olabilir).")
    return out


TRADES_PER_PAGE = 25
MAX_TRADE_PAGES = 20
PAGE_TZ_RE = re.compile(r'timezone"?\s*:\s*"([A-Za-z_]+(?:\\?/[A-Za-z_+\-0-9]+)+)"')


def _trade_time(text, season_year, tz):
    """"Nov 23, 11:27 pm" → zaman (sayfada yıl yok: ekim ve sonrası sezonun ilk yılı)."""
    t = datetime.strptime(f"2000 {_clean(text)}", "%Y %b %d, %I:%M %p")
    t = t.replace(year=season_year if t.month >= 10 else season_year + 1)
    return t.replace(tzinfo=tz) if tz else t.astimezone()


def parse_trades(html, league_id, season_year):
    """İşlem sayfasından (takas filtresi) gerçekleşen takaslar ve sayfadaki işlem sayısı (vetolar dahil):
    ([{at, sides: [{team_key, team_name, gets: [oyuncu]}, ×2]}], sayı).

    Her takas, ilk hücresi rowspan=2 olan iki satırdır; satırda bir takımın aldığı oyuncular, "Traded to" (veto: "Vetoed
    Trade to"), takım ve zaman yazar. Zaman hesabın saat dilimindedir; dilim sayfadaki ayarlardan okunur, yoksa bilgisayarınki."""
    soup = BeautifulSoup(html, "html.parser")
    table = soup.select_one("table.Tst-transaction-table")
    if table is None:
        if "Traded to" in html or "transactions" not in html:
            raise RuntimeError("Yahoo işlem sayfası okunamadı (sayfa düzeni değişmiş olabilir).")
        return [], 0
    m = PAGE_TZ_RE.search(html)
    tz = ZoneInfo(m.group(1).replace("\\", "")) if m else None
    team_re = re.compile(rf"/nba/{league_id}/(\d+)/?$")

    groups = []
    for tr in table.find_all("tr"):
        first = tr.find("td")
        if first is None:
            continue
        if first.get("rowspan") or not groups:
            groups.append([])
        groups[-1].append(tr)

    out = []
    for rows in groups:
        sides, at = [], None
        for tr in rows:
            if not any(_clean(td.get_text()).lower() == "traded to" for td in tr.find_all("td")):
                continue
            team = next((a for a in tr.find_all("a", href=True)
                         if team_re.search(a["href"].split("?")[0]) and _clean(a.get_text())), None)
            stamp = tr.select_one(".F-timestamp")
            gets = [_clean(a.get_text()) for a in tr.find_all("a", href=re.compile(r"/nba/players/\d+/?$"))]
            if team is None or stamp is None:
                raise RuntimeError("Yahoo işlem sayfasında takas satırı okunamadı (sayfa düzeni değişmiş olabilir).")
            at = _trade_time(stamp.get_text(), season_year, tz)
            sides.append({"team_key": team_re.search(team["href"].split("?")[0]).group(1),
                          "team_name": _clean(team.get_text()), "gets": [p for p in gets if p]})
        if len(sides) == 2:
            out.append({"at": at, "sides": sides})
        elif sides:
            print(f"⚠️  Lig {league_id}: {len(sides)} taraflı takas atlandı.")
    return out, len(groups)


def league_trades(league_id, season_year):
    """Ligin bu sezon gerçekleşen tüm takasları (işlem sayfası, sayfa başına 25 işlem)."""
    s, out = session(), []
    for page in range(MAX_TRADE_PAGES):
        html = get_html(s, f"{BASE}/nba/{league_id}/transactions?transactionsfilter=trade&count={page * TRADES_PER_PAGE}")
        found, n = parse_trades(html, league_id, season_year)
        out += found
        if n < TRADES_PER_PAGE:
            break
    return out


def detect_week(html):
    soup = BeautifulSoup(html, "html.parser")
    sel = soup.select_one("select option[selected]")
    for text in ([sel.get_text()] if sel else []) + [soup.get_text(" ")]:
        m = re.search(r"Week\s+(\d+)", text)
        if m:
            return m.group(1)
    return None


def parse_matchup(html, league_id):
    """Eşleşme sayfasından iki takımın kategori değerlerini çıkarır."""
    soup = BeautifulSoup(html, "html.parser")
    link_re = re.compile(rf"/nba/{league_id}/(\d+)/?(\?|$)")

    for table in soup.find_all("table"):
        rows = table.find_all("tr")
        header, header_idx = None, None
        for i, tr in enumerate(rows):
            cells = [_cat_name(c.get_text()) for c in tr.find_all(["th", "td"])]
            if sum(c in KNOWN_CATS for c in cells) >= 3:
                header, header_idx = cells, i
                break
        if header is None:
            continue

        teams = []
        for tr in rows[header_idx + 1:]:
            link = next((a for a in tr.find_all("a", href=True) if link_re.search(a["href"])), None)
            if not link:
                continue
            cells = [_clean(c.get_text()) for c in tr.find_all(["th", "td"])]
            # Sütunları sağdan hizala (istatistikler sondadır, isim sütunları değişebilir)
            offset = len(cells) - len(header)
            stats = {}
            for j, cat in enumerate(header):
                if cat in KNOWN_CATS and 0 <= j + offset < len(cells):
                    stats[cat] = cells[j + offset]
            teams.append({
                "team_id": link_re.search(link["href"]).group(1),
                "name": _clean(link.get_text()),
                "stats": stats,
            })
            if len(teams) == 2:
                break

        if len(teams) == 2:
            cats = [c for c in header if c in KNOWN_CATS]
            return cats, teams
    return None, None


def _num(v):
    if v is None:
        return None
    v = v.replace(",", "").strip()
    if v in ("", "-", "–"):
        return None
    try:
        return float(v)
    except ValueError:
        return None


def build_matchup(cats, teams):
    a, b = teams
    categories = []
    for cat in cats:
        display_only = is_display_only(cat)
        winner = None
        va, vb = _num(a["stats"].get(cat)), _num(b["stats"].get(cat))
        if not display_only and va is not None and vb is not None:
            if va == vb:
                winner = "TIE"
            else:
                a_better = va < vb if cat in LOWER_IS_BETTER else va > vb
                winner = a["team_id"] if a_better else b["team_id"]
        categories.append({"name": cat, "display_only": display_only, "winner": winner})

    out_teams = []
    for t in (a, b):
        out_teams.append({
            "team_key": t["team_id"],
            "name": t["name"],
            "stats": t["stats"],
            "wins": sum(1 for c in categories if c["winner"] == t["team_id"]),
            "ties": sum(1 for c in categories if c["winner"] == "TIE"),
        })
    return {"categories": categories, "teams": out_teams}


def scoreboard(league_id, week=None):
    league_id = str(league_id).strip()
    if not league_id.isdigit():
        raise ValueError("Lig ID sadece rakamlardan oluşmalı.")
    s = session()
    league_html = get_html(s, f"{BASE}/nba/{league_id}")
    teams = league_teams(league_html, league_id)
    if not teams:
        DEBUG_FILE.write_text(league_html, encoding="utf-8")
        raise RuntimeError(f"Ligde takım bulunamadı (sayfa {DEBUG_FILE} dosyasına kaydedildi).")

    week_q = f"&week={week}" if week else ""

    def fetch(tid):
        html = get_html(s, f"{BASE}/nba/{league_id}/matchup?mid1={tid}{week_q}")
        return tid, html

    seen, matchups, detected_week, last_html = set(), [], week, None
    with ThreadPoolExecutor(max_workers=6) as pool:
        pages = list(pool.map(fetch, sorted(teams, key=int)))

    for tid, html in pages:
        if tid in seen:
            continue
        last_html = html
        detected_week = detected_week or detect_week(html)
        cats, pair = parse_matchup(html, league_id)
        if not pair:
            continue
        ids = {pair[0]["team_id"], pair[1]["team_id"]}
        if ids & seen:
            continue
        seen |= ids
        for t in pair:
            t["name"] = t["name"] or teams.get(t["team_id"], t["team_id"])
        matchups.append(build_matchup(cats, pair))

    if not matchups:
        if last_html:
            DEBUG_FILE.write_text(last_html, encoding="utf-8")
        raise RuntimeError(
            f"Eşleşme tablosu okunamadı. Sayfa {DEBUG_FILE} dosyasına kaydedildi; bu dosyayı gönderirsen ayrıştırıcıyı düzeltirim."
        )

    for m in matchups:
        m["week"] = detected_week
        m["status"] = None
    return {"week": detected_week, "league_id": league_id, "source": "yahoo_web", "matchups": matchups}