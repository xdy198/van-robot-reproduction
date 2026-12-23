@echo off
setlocal
cd /d "%~dp0"
title Van-Robot Routing System
set "PY=.venv\Scripts\python.exe"

if exist "%PY%" "%PY%" -c "import sys" >nul 2>nul || rmdir /s /q .venv >nul 2>nul
if not exist "%PY%" (
  echo [1/3] Creating Python environment ...
  py -3.12 -m venv .venv >nul 2>nul || py -3 -m venv .venv >nul 2>nul || python -m venv .venv
)
if not exist "%PY%" (
  echo.
  echo Python was not found. Install Python 3.12 from https://www.python.org/downloads/
  echo and tick "Add python.exe to PATH", then double-click start.bat again.
  pause
  exit /b 1
)

"%PY%" -c "import fastapi, uvicorn, numba, scipy" >nul 2>nul
if errorlevel 1 (
  echo [2/3] Installing packages, first start only, 1-3 minutes ...
  "%PY%" -m pip install --disable-pip-version-check -q -r requirements.txt
  if errorlevel 1 (
    echo.
    echo Installation failed. Check the internet connection and try again.
    pause
    exit /b 1
  )
)

echo [3/3] Starting. The browser opens by itself.
"%PY%" server\run.py %*
if errorlevel 1 pause
