@echo off
setlocal
title Family App - Helfer der Verwaltung entfernen
net session >nul 2>nul
if errorlevel 1 (
  echo Windows fragt gleich nach Administratorrechten.
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0werkzeuge\helfer-einrichten.ps1" -Entfernen
echo.
pause
