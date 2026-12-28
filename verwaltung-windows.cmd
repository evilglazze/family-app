@echo off
setlocal
title Family App Verwaltung
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo [FEHLER] Node.js wurde nicht gefunden.
  echo Bitte die LTS-Version von https://nodejs.org installieren und dieses Fenster neu starten.
  echo.
  pause
  exit /b 1
)
node server\start.js --verwaltung --oeffnen
echo.
echo Dieses Fenster kann geschlossen werden.
pause
