"""Yahoo girişi ve (isteğe bağlı) lig kadrolarını league_rosters.json'a yazma.

Kullanım:
  python -m app.sources.yahoo_bot --login    -> SADECE giriş: çerezleri kaydeder. Panel ligleri kendisi çeker.
  python -m app.sources.yahoo_bot            -> giriş + lig sayfasına git, ENTER (yedek JSON dosyası için)
  python -m app.sources.yahoo_bot 123456     -> lig ID ile, ENTER beklemeden

Hız için: Chrome sadece giriş için kullanılır, sayfalar oturum çerezleriyle
paralel indirilir. Chrome profili 'chrome_profile' klasöründe saklanır,
böylece her seferinde yeniden giriş yapmak gerekmez.
"""
import json
import re
import sys
import time
from concurrent.futures import ThreadPoolExecutor

import requests
from selenium import webdriver
from selenium.webdriver.common.by import By
from selenium.webdriver.support import expected_conditions as EC
from selenium.webdriver.support.ui import WebDriverWait

from app.config import (
    CHROME_PROFILE_DIR as PROFILE_DIR,
    LEAGUE_ID_FILE,
    LEAGUE_ROSTERS_FILE,
    YAHOO_COOKIE_FILE as COOKIE_FILE,
)
from app.sources.yahoo_web import fix_generic_names, parse_players, parse_teams

BASE = "https://basketball.fantasysports.yahoo.com"


def start_driver():
    opts = webdriver.ChromeOptions()
    opts.page_load_strategy = "eager"  # reklamların yüklenmesini bekleme
    opts.add_argument(f"--user-data-dir={PROFILE_DIR}")
    opts.add_experimental_option("prefs", {"profile.managed_default_content_settings.images": 2})
    return webdriver.Chrome(options=opts)


def session_from_driver(driver):
    s = requests.Session()
    s.headers["User-Agent"] = driver.execute_script("return navigator.userAgent")
    for c in driver.get_cookies():
        s.cookies.set(c["name"], c["value"], domain=c.get("domain"), path=c.get("path", "/"))
    return s


def get_with_driver(driver, url, css):
    """Yedek yol: sayfa JS ile yükleniyorsa Chrome'da aç, eleman gelene kadar bekle."""
    driver.get(url)
    try:
        WebDriverWait(driver, 10).until(EC.presence_of_element_located((By.CSS_SELECTOR, css)))
    except Exception:
        pass
    return driver.page_source


def login_only():
    """Chrome'da giriş yapılır, çerezler yahoo_cookies.json'a yazılır."""
    driver = start_driver()
    driver.get(BASE + "/nba")
    if "login.yahoo.com" in driver.current_url or "login" in driver.title.lower():
        input("Açılan Chrome'da Yahoo'ya giriş yap. Fantasy sayfası açılınca ENTER'a bas...")
    else:
        print("Oturum zaten açık.")
    COOKIE_FILE.write_text(json.dumps(driver.get_cookies(), indent=2), encoding="utf-8")
    driver.quit()
    print("✅ Giriş çerezleri kaydedildi (yahoo_cookies.json). Ligini artık panelden seçebilirsin.")


def scrape(league_id=None):
    start = time.time()
    driver = start_driver()

    if league_id:
        driver.get(f"{BASE}/nba/{league_id}")
        if "login.yahoo.com" in driver.current_url:
            input("Oturum kapalı. Açılan Chrome'da giriş yap, lig sayfası açılınca ENTER'a bas...")
    else:
        driver.get(BASE + "/nba")
        input("Giriş yap ve liginin ana sayfasını aç (URL .../nba/123456), sonra ENTER'a bas...")
        m = re.search(r"/nba/(\d+)", driver.current_url)
        if not m:
            driver.quit()
            raise SystemExit(f"❌ Lig ID bulunamadı. Şu anki URL: {driver.current_url}")
        league_id = m.group(1)

    LEAGUE_ID_FILE.write_text(str(league_id), encoding="utf-8")
    # Panelin haftalık sonuçları çekebilmesi için oturum çerezlerini kaydet
    COOKIE_FILE.write_text(json.dumps(driver.get_cookies(), indent=2), encoding="utf-8")
    session = session_from_driver(driver)
    league_url = f"{BASE}/nba/{league_id}"

    # 1) Takımlar + puan durumu
    teams = parse_teams(session.get(league_url, timeout=20).text, league_id)
    if not teams:
        teams = parse_teams(get_with_driver(driver, league_url, "table a[href]"), league_id)
    if not teams:
        driver.quit()
        raise SystemExit("❌ Takım bulunamadı. Lig ana sayfasında puan durumu görünüyor mu?")

    fix_generic_names(session, league_id, teams)

    # 2) Kadrolar: paralel indir
    urls = {tid: f"{league_url}/{tid}" for tid in teams}

    def fetch(tid):
        try:
            return tid, parse_players(session.get(urls[tid], timeout=20).text)
        except requests.RequestException:
            return tid, []

    with ThreadPoolExecutor(max_workers=6) as pool:
        rosters = dict(pool.map(fetch, urls))

    # Boş gelenler için Chrome yedeği
    for tid, players in rosters.items():
        if not players:
            rosters[tid] = parse_players(get_with_driver(driver, urls[tid], "table a.name"))

    driver.quit()

    league = {}
    for tid, info in sorted(teams.items(), key=lambda x: int(x[0])):
        league[info["name"]] = {
            "team_id": int(tid),
            "rank": info["rank"],
            "record": info["record"],
            "players": rosters.get(tid, []),
        }
        print(f"  - {info['name']}: {len(league[info['name']]['players'])} oyuncu ({info['record'] or 'kayıt yok'})")

    with open(LEAGUE_ROSTERS_FILE, "w", encoding="utf-8") as f:
        json.dump(league, f, ensure_ascii=False, indent=4)

    print(f"\n✅ {len(league)} takım yazıldı ({time.time() - start:.1f} sn).")
    print(f"Sonraki sefer: python -m app.sources.yahoo_bot {league_id}")


if __name__ == "__main__":
    if "--login" in sys.argv:
        login_only()
        sys.exit(0)
    arg = sys.argv[1] if len(sys.argv) > 1 else None
    if not arg and LEAGUE_ID_FILE.exists():
        arg = LEAGUE_ID_FILE.read_text(encoding="utf-8").strip() or None
    scrape(arg)