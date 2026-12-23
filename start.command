#!/bin/bash
cd "$(dirname "$0")" || exit 1
PY=.venv/bin/python
if ! "$PY" -c 'import sys' 2>/dev/null; then
  rm -rf .venv
  python3 -m venv .venv || { echo 'Install Python 3.12 from https://www.python.org/downloads/'; read -r; exit 1; }
fi
if ! "$PY" -c 'import fastapi, uvicorn, numba, scipy' 2>/dev/null; then
  echo 'Installing packages (first start only) ...'
  "$PY" -m pip install -q -r requirements.txt || { echo 'Installation failed. Check the internet connection.'; read -r; exit 1; }
fi
exec "$PY" server/run.py "$@"
