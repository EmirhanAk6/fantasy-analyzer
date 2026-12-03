"""FastAPI uygulaması: güvenlik katmanı, API router'ı, React arayüzü ve arka plan kayıt zamanlayıcısı.

Çalıştırma: python -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --proxy-headers
"""
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse, HTMLResponse
from fastapi.staticfiles import StaticFiles

from app import security
from app.api import v1
from app.config import FRONTEND_DIST
from app.services import public
from app.services.history import SnapshotScheduler
from app.services.publish import PublishScheduler

scheduler = SnapshotScheduler()
publisher = PublishScheduler()


@asynccontextmanager
async def lifespan(app):
    # Yayın modunda (bulut) veri sadece okunur; arka plan işleri bilgisayardaki panelde çalışır.
    if not public.enabled():
        scheduler.start()   # DATABASE_URL ayarlıysa günlük geçmiş
        publisher.start()   # PUBLISH_* ayarlıysa yayına gönderme
    yield
    scheduler.stop()
    publisher.stop()


# API dokümanı /api/docs'ta (şifre korumalı); /redoc kapalı
app = FastAPI(
    title="Fantazi Panel API",
    version="1.0.0",
    docs_url="/api/docs",
    redoc_url=None,
    openapi_url="/api/openapi.json",
    lifespan=lifespan,
)
# Her istek şifre kontrolünden geçer (yayın modunda şifre yerine istek sınırı)
app.middleware("http")(security.auth_middleware)

app.include_router(v1.router)

# Arayüz: sadece frontend/dist sunulur; klasördeki diğer dosyalar (çerezler, .env) asla
app.mount("/assets", StaticFiles(directory=FRONTEND_DIST / "assets", check_dir=False), name="assets")

NOT_BUILT = """<!doctype html><html lang="tr"><meta charset="utf-8"><title>Fantazi Panel</title>
<body style="font-family:sans-serif;background:#212529;color:#fff;padding:2rem">
<h2>Arayüz henüz derlenmemiş</h2>
<p><code>frontend</code> klasöründe şunları çalıştır (Node.js gerekir):</p>
<pre>npm install
npm run build</pre>
<p><code>baslat.bat</code> bunu otomatik yapar. API çalışıyor: <a style="color:#4dabf7" href="/api/docs">/api/docs</a></p>
</body></html>"""


# frontend/public'teki kök dosyalar (simgeler, manifest): sadece bu liste sunulur
ROOT_FILES = {
    "apple-touch-icon.png": "image/png",
    "apple-touch-icon-precomposed.png": "image/png",  # eski iOS bu adı da dener
    "favicon-32.png": "image/png",
    "icon-192.png": "image/png",
    "icon-512.png": "image/png",
    "manifest.webmanifest": "application/manifest+json",
}


@app.get("/{name}", include_in_schema=False)
def root_file(name: str):
    if name not in ROOT_FILES:
        raise HTTPException(404)
    path = FRONTEND_DIST / ("apple-touch-icon.png" if name.startswith("apple-touch-icon") else name)
    if not path.exists():
        raise HTTPException(404)
    return FileResponse(path, media_type=ROOT_FILES[name], headers={"Cache-Control": "public, max-age=86400"})


@app.get("/", include_in_schema=False)
def index():
    page = FRONTEND_DIST / "index.html"
    if not page.exists():
        return HTMLResponse(NOT_BUILT, status_code=503)
    return FileResponse(page, media_type="text/html")
