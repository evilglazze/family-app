@echo off
setlocal
title Family App Verwaltung - Autostart entfernen
net session >nul 2>nul
if errorlevel 1 (
  echo Windows fragt gleich nach Administratorrechten.
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0werkzeuge\autostart-windows.ps1" -Verwaltung -Entfernen
echo.
pause
