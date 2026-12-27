@echo off
title F1 25 AI Race Engineer (Pit Wall)
cd /d "%~dp0"
echo =========================================================
echo   Ingeniero de Carrera IA para EA Sports F1 25
echo   Dashboard: http://localhost:3000
echo   Telemetria UDP: Puerto 20779 (reenvio desde SimHub)
echo =========================================================
powershell -NoProfile -Command "try { $r = Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:3000/api/health' -TimeoutSec 1; exit 0 } catch { exit 1 }"
if %errorlevel%==0 (
  echo El servidor ya estaba activo. Abriendo el dashboard...
  start "" "http://localhost:3000"
  timeout /t 3 >nul
  exit /b 0
)
start "" "http://localhost:3000"
node src/server.js
pause
