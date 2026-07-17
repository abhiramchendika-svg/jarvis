@echo off
title J.A.R.V.I.S. launcher
cd /d "%~dp0"
echo Booting J.A.R.V.I.S. at http://localhost:8321 ...
start "" http://localhost:8321
python -m http.server 8321 2>nul || py -m http.server 8321
