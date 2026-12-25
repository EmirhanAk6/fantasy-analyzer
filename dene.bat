@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Fantazi Panel - DENEME
set PYTHONUTF8=1
REM Bir dali canliya almadan dener (bkz. app/dene.py). Bastan baslamak icin: dene.bat --sifirla
python -m app.dene %*
echo.
pause
