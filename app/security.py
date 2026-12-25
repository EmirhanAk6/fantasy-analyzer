"""Panel güvenliği: şifre koruması, hatalı deneme sınırı ve güvenlik başlıkları.

- Kullanıcı adı / şifre .env dosyasından okunur (PANEL_USER, PANEL_PASSWORD).
- Şifre yoksa veya zayıfsa ilk çalıştırmada güçlü bir şifre üretilip .env'e yazılır
  ve konsola bir kez basılır.
- Aynı adresten 15 dakikada 10 hatalı denemede o adres 15 dakika kilitlenir.
- Yayın modunda (PUBLIC_LEAGUE_ID) şifre sorulmaz: site herkese açık ve salt okunur (istisnalar: lig isteği, güncelleme isteği ve takas oylaması);
  bunun yerine adres başına istek sınırı uygulanır ve /api/docs kapalıdır.
"""
import base64
import os
import re
import secrets
import time

from fastapi import Request
from fastapi.responses import PlainTextResponse, Response

from app.config import ENV_FILE, PUBLIC_RATE_LIMIT, public_league_id

MIN_PASSWORD_LEN = 12
MAX_FAILS = 10
FAIL_WINDOW = 15 * 60
LOCK_SECONDS = 15 * 60

SECURITY_HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
    "Strict-Transport-Security": "max-age=31536000",
    # Arayüz tamamen yerelden sunulur (React derlemesi); dışarıdan script yok.
    # Tek dış kaynak: oyuncu fotoğrafları (NBA'in resmî görsel sunucusu, sadece img)
    "Content-Security-Policy": (
        "default-src 'self'; "
        "script-src 'self'; "
        "style-src 'self' 'unsafe-inline'; "
        "img-src 'self' data: https://cdn.nba.com; "
        "font-src 'self' data:; "
        "connect-src 'self'; "
        "frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
    ),
}
# /api/docs (Swagger) kendi dosyalarını CDN'den yükler ve satır içi script kullanır
DOCS_CSP = (
    "default-src 'self'; "
    "script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; "
    "style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; "
    "img-src 'self' data: https://fastapi.tiangolo.com; "
    "connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
)


def _load_env():
    values = {}
    if ENV_FILE.exists():
        for line in ENV_FILE.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            values[k.strip()] = v.strip().strip('"').strip("'")
    return values


def _write_env(values):
    lines = ["# Fantazi Panel giriş bilgileri - KİMSEYLE PAYLAŞMA, GitHub'a yükleme"]
    lines += [f"{k}={v}" for k, v in values.items()]
    ENV_FILE.write_text("\n".join(lines) + "\n", encoding="utf-8")


def ensure_credentials():
    env = _load_env()
    user = os.environ.get("PANEL_USER") or env.get("PANEL_USER") or "panel"
    password = os.environ.get("PANEL_PASSWORD") or env.get("PANEL_PASSWORD") or ""
    if len(password) < MIN_PASSWORD_LEN:
        password = secrets.token_urlsafe(18)
        env.update(PANEL_USER=user, PANEL_PASSWORD=password)
        _write_env(env)
        print("\n" + "=" * 62)
        print("🔐 Panel için yeni giriş bilgileri oluşturuldu (.env dosyasında):")
        print(f"   Kullanıcı adı : {user}")
        print(f"   Şifre         : {password}")
        print("   Bunları tarayıcının şifre yöneticisine kaydet.")
        print("=" * 62 + "\n")
    return user, password


# Yayın modunda şifre yok; .env yazılmaz (bulutta .env dosyası olmaz)
USER, PASSWORD = (None, None) if public_league_id() else ensure_credentials()
_fails = {}   # istemci -> [deneme zamanları]
_locked = {}  # istemci -> kilit bitiş zamanı


def client_key(request: Request):
    # uvicorn --proxy-headers, Tailscale'den gelen gerçek adresi request.client'a yazar.
    # X-Forwarded-For başlığı doğrudan okunmaz: saldırgan sahte değer yazıp kilidi atlatamasın.
    return request.client.host if request.client else "unknown"


def _check(header):
    if not header.startswith("Basic "):
        return None  # hiç bilgi gönderilmedi (ilk ziyaret)
    try:
        user, _, pw = base64.b64decode(header[6:]).decode("utf-8").partition(":")
    except Exception:
        return False
    ok_user = secrets.compare_digest(user.encode(), USER.encode())
    ok_pw = secrets.compare_digest(pw.encode(), PASSWORD.encode())
    return ok_user and ok_pw


_hits = {}  # yayın modu: istemci -> (dakika, istek sayısı)
DOCS_PATHS = ("/api/docs", "/api/openapi.json")
PUBLIC_POST_PATH = "/api/v1/league-requests"  # ziyaretçinin lig isteği
# Yayın modunda yazılabilen diğer uçlar: ligi güncelleme isteği ve takas oylaması (kişisel link ya da yönetici anahtarıyla; kurallar services/votes.py)
PUBLIC_POST_RE = re.compile(r"^/api/v1/(leagues/\d{1,12}/refresh|polls/\d+/vote|vote/telegram|vote/telegram/unlink|admin/polls|admin/polls/\d+/cancel|admin/managers|admin/vote-rule)$")


def _finish(request, response):
    for k, v in SECURITY_HEADERS.items():
        response.headers.setdefault(k, v)
    if request.url.path == "/api/docs":
        response.headers["Content-Security-Policy"] = DOCS_CSP
    if request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    return response


async def public_middleware(request: Request, call_next):
    """Yayın modu: şifre yok, salt okunur (sadece GET/HEAD; istisnalar lig/güncelleme isteği ve takas oylaması POST'ları),
    adres başına dakikada PUBLIC_RATE_LIMIT istek."""
    allowed_post = request.method == "POST" and (
        request.url.path == PUBLIC_POST_PATH or PUBLIC_POST_RE.match(request.url.path))
    if request.method not in ("GET", "HEAD") and not allowed_post:
        return _finish(request, PlainTextResponse("Sadece okuma.", status_code=405))
    if request.url.path in DOCS_PATHS:
        return _finish(request, PlainTextResponse("Bulunamadı.", status_code=404))
    key = client_key(request)
    minute = int(time.time() // 60)
    last, count = _hits.get(key, (minute, 0))
    count = count + 1 if last == minute else 1
    _hits[key] = (minute, count)
    if len(_hits) > 10000:  # eski kayıtları temizle
        for k in [k for k, (m, _) in _hits.items() if m != minute]:
            _hits.pop(k, None)
    if count > PUBLIC_RATE_LIMIT:
        return _finish(request, PlainTextResponse("Çok fazla istek. Biraz sonra tekrar deneyin.", status_code=429))
    return _finish(request, await call_next(request))


async def auth_middleware(request: Request, call_next):
    if public_league_id():
        return await public_middleware(request, call_next)
    key = client_key(request)
    now = time.time()
    if _locked.get(key, 0) > now:
        return PlainTextResponse("Çok fazla hatalı deneme. 15 dakika sonra tekrar deneyin.", status_code=429)

    result = _check(request.headers.get("authorization", ""))
    if result is not True:
        if result is False:
            recent = [t for t in _fails.get(key, []) if now - t < FAIL_WINDOW] + [now]
            _fails[key] = recent
            if len(recent) >= MAX_FAILS:
                _locked[key] = now + LOCK_SECONDS
                _fails.pop(key, None)
                print(f"⚠️  {key} adresi çok fazla hatalı giriş denemesi nedeniyle 15 dk kilitlendi.")
        return Response(
            status_code=401,
            headers={"WWW-Authenticate": 'Basic realm="Fantazi Panel", charset="UTF-8"', **SECURITY_HEADERS},
        )

    _fails.pop(key, None)
    return _finish(request, await call_next(request))