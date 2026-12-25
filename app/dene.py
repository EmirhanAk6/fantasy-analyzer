"""Bir dalı canlıya almadan deneme: python -m app.dene   (Windows'ta dene.bat)

Canlı siteye ve asıl veritabanına yazılmaz:
- Asıl yerel veritabanının kopyası (`<ad>_dene`) kullanılır; yayın hedefi de (PUBLISH_DATABASE_URL) bu kopyadır, Supabase değil.
- Ayrı klasörden (git worktree) çalışınca ayarlar ve Yahoo çerezleri asıl klasörden bir kez kopyalanır.
- İki sunucu açılır: kişisel panel (8001, aynı zamanda yayıncı) ve sitenin ziyaretçiye görünen hâli (8002).
`--sifirla`: kopya veritabanını silip yeniden oluşturur. Asıl panel (`baslat.bat`, 8000) bu sırada açık kalabilir.
"""
import os
import shutil
import subprocess
import sys
import time
from pathlib import Path

from sqlalchemy.engine import make_url

from app import config
from app.db.migrate import upgrade
from app.db.session import normalize_url

PANEL_PORT, SITE_PORT = 8001, 8002
CONTAINER = "fantazi-db"
ADMIN_KEY = "deneme"
LOCAL_FILES = [config.ENV_FILE, config.YAHOO_CONFIG_FILE, config.YAHOO_TOKEN_FILE, config.YAHOO_COOKIE_FILE,
               config.LEAGUE_ID_FILE, config.LEAGUE_ROSTERS_FILE]


def main_folder():
    """Asıl klasör (worktree'den çalışılıyorsa), değilse bu klasör."""
    r = subprocess.run(["git", "rev-parse", "--path-format=absolute", "--git-common-dir"], cwd=config.ROOT_DIR,
                       capture_output=True, text=True)
    return Path(r.stdout.strip()).parent if r.returncode == 0 else config.ROOT_DIR


def copy_settings(source, target=config.ROOT_DIR):
    """Ayar dosyalarını asıl klasörden alır; bu klasörde varsa dokunmaz."""
    if source.resolve() == target.resolve():
        return []
    copied = []
    for name in (f.name for f in LOCAL_FILES):
        if (source / name).exists() and not (target / name).exists():
            shutil.copy2(source / name, target / name)
            copied.append(name)
    return copied


def trial_url(url):
    """Kopya veritabanının adresi. Asıl adres bu bilgisayarda değilse hata: buluttaki veritabanı denemede kullanılmaz."""
    u = make_url(normalize_url(url))
    if u.host not in ("127.0.0.1", "localhost"):
        raise RuntimeError("DATABASE_URL bu bilgisayardaki veritabanını göstermiyor, deneme durduruldu.")
    if u.database.endswith("_dene"):
        raise RuntimeError("DATABASE_URL zaten deneme veritabanını gösteriyor. .env'de asıl veritabanı yazmalı.")
    return u.set(database=f"{u.database}_dene")


def trial_env(url, league_id):
    """Sunucuların ortamı; .env'deki değerlerin yerine geçer. (panel, site)"""
    text = url.render_as_string(hide_password=False)
    base = {**os.environ, "DATABASE_URL": text, "PUBLISH_DATABASE_URL": text, "PUBLISH_LEAGUE_ID": league_id,
            "VOTE_LEAGUE_ID": league_id, "ADMIN_KEY": ADMIN_KEY, "SITE_URL": f"http://localhost:{SITE_PORT}"}
    base.pop("PUBLIC_LEAGUE_ID", None)
    return base, {**base, "PUBLIC_LEAGUE_ID": league_id}


def _in_container(command):
    return subprocess.run(["docker", "exec", CONTAINER, "sh", "-c", command], capture_output=True, text=True)


def prepare_database(source, target, reset=False):
    """Asıl veritabanını kopyalar (varsa ve reset değilse olduğu gibi kullanır). Asıl veritabanı sadece okunur."""
    user, src, dst = source.username, source.database, target.database
    if reset:
        _in_container(f"dropdb -U {user} --if-exists --force {dst}")
    exists = _in_container(f"psql -U {user} -d {src} -tAc \"SELECT 1 FROM pg_database WHERE datname = '{dst}'\"")
    if exists.returncode:
        raise RuntimeError(f"Veritabanına ulaşılamadı. Docker Desktop açık mı?\n{exists.stderr.strip()}")
    if exists.stdout.strip() == "1":
        return False
    r = _in_container(f"createdb -U {user} {dst} && pg_dump -U {user} -Fc -f /tmp/{dst}.dump {src} "
                      f"&& pg_restore -U {user} -d {dst} /tmp/{dst}.dump && rm -f /tmp/{dst}.dump")
    if r.returncode:
        _in_container(f"dropdb -U {user} --if-exists --force {dst}; rm -f /tmp/{dst}.dump")
        raise RuntimeError(f"Veritabanı kopyalanamadı:\n{r.stderr.strip()}")
    return True


def build_frontend():
    npm = shutil.which("npm")
    if not npm:
        raise RuntimeError("Node.js bulunamadı, arayüz derlenemedi.")
    for args in (["install", "--no-audit", "--no-fund", "--loglevel=error"], ["run", "build"]):
        subprocess.run([npm, *args], cwd=config.ROOT_DIR / "frontend", check=True)


def _serve(port, env):
    return subprocess.Popen([sys.executable, "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", str(port),
                             "--log-level", "warning"], cwd=config.ROOT_DIR, env=env)


def main(args):
    copied = copy_settings(main_folder())
    if copied:
        print(f"Asıl klasörden alındı: {', '.join(copied)}")
    url = config.get_env("DATABASE_URL")
    if not url:
        raise RuntimeError(".env içinde DATABASE_URL yok; deneme için yerel veritabanı gerekli.")
    target = trial_url(url)
    league = next(iter(config._id_list(config.get_env("PUBLISH_LEAGUE_ID"))), None) or "37808"
    created = prepare_database(make_url(normalize_url(url)), target, reset="--sifirla" in args)
    print("Veritabanı kopyalandı." if created else "Önceki denemenin veritabanı kullanılıyor (baştan başlamak için --sifirla).")
    if upgrade(target.render_as_string(hide_password=False)):
        raise RuntimeError("Deneme veritabanının şeması güncellenemedi.")
    build_frontend()
    panel_env, site_env = trial_env(target, league)
    servers = [_serve(PANEL_PORT, panel_env), _serve(SITE_PORT, site_env)]
    print(f"""
  DENEME MODU: canlı siteye hiçbir şey gönderilmez.
  Site (ziyaretçinin göreceği):  http://localhost:{SITE_PORT}/?lig={league}
  Yönetim (anahtar: {ADMIN_KEY}):    http://localhost:{SITE_PORT}/?lig={league}#yonetim
  Kişisel panel:                 http://localhost:{PANEL_PORT}
  İlk veri birkaç dakikada gelir. Durdurmak için Ctrl+C.
""", flush=True)
    try:
        while all(p.poll() is None for p in servers):
            time.sleep(1)
        print("Sunuculardan biri durdu (hata yukarıda). 8001 ya da 8002 portu kullanımda olabilir.")
        return 1
    except KeyboardInterrupt:
        return 0
    finally:
        for p in servers:
            p.terminate()


if __name__ == "__main__":
    try:
        sys.exit(main(sys.argv[1:]))
    except (RuntimeError, subprocess.CalledProcessError, FileNotFoundError) as e:
        print(f"[HATA] {e}")
        sys.exit(1)
