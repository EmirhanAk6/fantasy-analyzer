"""FastAPI uygulaması: güvenlik katmanı, router'lar ve panel sayfası.

Çalıştırma: python -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --proxy-headers
"""
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.responses import FileResponse

from app import security
from app.api import legacy, v1
from app.config import INDEX_FILE
from app.services.history import SnapshotScheduler

scheduler = SnapshotScheduler()


@asynccontextmanager
async def lifespan(app):
    # Veritabanı ayarlıysa arka planda düzenli kayıt (günlük geçmiş) alınır
    scheduler.start()
    yield
    scheduler.stop()


# API dokümanı /api/docs'ta (şifre korumalı); /redoc kapalı
app = FastAPI(
    title="Fantazi Panel API",
    version="1.0.0",
    docs_url="/api/docs",
    redoc_url=None,
    openapi_url="/api/openapi.json",
    lifespan=lifespan,
)
# Her istek şifre kontrolünden geçer
app.middleware("http")(security.auth_middleware)

app.include_router(v1.router)
app.include_router(legacy.router)


@app.get("/", include_in_schema=False)
def index():
    """Panel sayfası. Sadece index.html sunulur; klasördeki diğer dosyalar (çerezler, .env) asla."""
    return FileResponse(INDEX_FILE, media_type="text/html")
