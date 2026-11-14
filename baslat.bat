@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Fantazi Panel
echo.
REM Veritabanı: .env içinde DATABASE_URL varsa Docker'daki PostgreSQL başlatılır ve şema güncellenir
findstr /b "DATABASE_URL=" .env >nul 2>&1
if %errorlevel%==0 (
    echo  Veritabani baslatiliyor ^(Docker^)...
    docker compose up -d --wait db >nul || echo  [UYARI] Veritabani container'i baslatilamadi ^(hata yukarida^). Panel veritabanisiz acilacak.
    python -m app.db.migrate
    echo.
)
echo  Fantazi Panel baslatiliyor...
echo  Bu bilgisayardan: http://localhost:8000
echo  Bu pencereyi KAPATMA - kapatirsan site durur.
echo.
REM Sunucu SADECE bu bilgisayara (127.0.0.1) acilir. Disaridan erisim Tailscale uzerinden olur.
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --proxy-headers
echo.
echo  Sunucu durdu.
pause
