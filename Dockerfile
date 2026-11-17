# Yayındaki site (Render): sadece yayın modunda çalışır, veri Supabase'den okunur.
# Yerelde kullanılmaz; bilgisayarda baslat.bat kullanılır.

# 1) Arayüzü derle
FROM node:22-slim AS frontend
WORKDIR /src/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

# 2) Python sunucusu
FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY alembic.ini ./
COPY migrations ./migrations
COPY app ./app
COPY --from=frontend /src/frontend/dist ./frontend/dist
RUN useradd --create-home appuser
USER appuser

# Render PORT değişkenini verir. Konteyner içinde 0.0.0.0 gerekir (Render'ın kendi ağı);
# bilgisayardaki panel yine sadece 127.0.0.1'e bağlanır.
CMD python -m app.db.migrate; exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-10000} --proxy-headers --forwarded-allow-ips="*"
