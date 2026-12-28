@echo off
setlocal
title Family App - Backup zurueckspielen
net session >nul 2>nul
if errorlevel 1 (
  echo Windows fragt gleich nach Administratorrechten.
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)
cd /d "%~dp0"
node server\start.js --wiederherstellen
echo.
pause
