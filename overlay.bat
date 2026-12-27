@echo off
title F1 25 AI Team Radio Overlay (Siempre Encima)
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0overlay-window.ps1"
