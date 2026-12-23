# -*- coding: utf-8 -*-
"""Start the server on this computer only and open the browser. Used by start.bat and start.command."""
import socket, sys, threading, time, urllib.request, webbrowser
from pathlib import Path

import uvicorn

sys.path.insert(0, str(Path(__file__).resolve().parent))


def ours(port):
    """True if this system is already running on the port."""
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/health", timeout=1) as r:
            return b'"engine"' in r.read()
    except OSError:
        return False


def free(port):
    with socket.socket() as s:
        try:
            s.bind(("127.0.0.1", port)); return True
        except OSError:
            return False


def open_when_ready(port):
    for _ in range(120):
        if ours(port):
            webbrowser.open(f"http://127.0.0.1:{port}/"); return
        time.sleep(0.5)


if __name__ == "__main__":
    browser = "--no-browser" not in sys.argv
    for port in range(8000, 8020):
        if ours(port):
            print(f"Already running: http://127.0.0.1:{port}/")
            if browser: webbrowser.open(f"http://127.0.0.1:{port}/")
            break
        if free(port):
            print(f"\n  http://127.0.0.1:{port}/   (Ctrl+C or close this window to stop)\n", flush=True)
            if browser: threading.Thread(target=open_when_ready, args=(port,), daemon=True).start()
            uvicorn.run("app:app", host="127.0.0.1", port=port, log_level="warning")
            break
    else:
        sys.exit("No free port between 8000 and 8019.")
