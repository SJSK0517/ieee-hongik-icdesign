@echo off
setlocal
cd /d "%~dp0"
title Hongik IC Lab - Keep this window open
wsl.exe -d Ubuntu-24.04 --exec python3 -B studio/server.py --open
if errorlevel 1 pause
