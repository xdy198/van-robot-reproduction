# -*- coding: utf-8 -*-
"""Web server of the van-robot reproduction system. It only wraps core/engine.py; no algorithm lives here.

GET  /api/health                         server and solver state
POST /api/solve  {sizes, seed, rule}     full Rotterdam case (195 customers), plan after each of the five steps
POST /api/pair   {group, rule}           100-customer group, best plan without and with parcel splitting
One solve at a time (lock); identical requests are answered from cache/.
"""
import hashlib, json, os, sys, threading, time
from pathlib import Path
from typing import Literal

from fastapi import FastAPI
from fastapi.responses import RedirectResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field

ROOT = Path(__file__).resolve().parent.parent
CORE, CACHE = ROOT / "core", ROOT / "cache"
CACHE.mkdir(exist_ok=True)
sys.path.insert(0, str(CORE))
# A cached answer is valid only for the exact program and distances that produced it.
VERSION = hashlib.sha256(b"".join((CORE / f).read_bytes() for f in ("engine.py", "rotterdam_tables_v2.py", "rotterdam_osrm.json"))).hexdigest()[:10]

lock = threading.Lock()
state = {"engine": "loading", "error": None, "running": None}
Rule = Literal["strict", "nearest"]


class SolveIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    sizes: int = Field(1, ge=1, le=10)
    seed: int = Field(3, ge=0, le=9999)
    rule: Rule = "strict"


class PairIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    group: int = Field(15, ge=1, le=20)
    rule: Rule = "strict"


def cached(name, compute):
    """Return the stored answer for these parameters, or compute it (one at a time) and store it."""
    f = CACHE / f"{name}_{VERSION}.json"
    with lock:
        if f.exists():
            try:
                return {**json.loads(f.read_text(encoding="utf-8")), "from_cache": True}
            except ValueError:
                pass  # unreadable cache file: compute again
        state["running"] = name
        try:
            t = time.perf_counter()
            result = compute()
            out = dict(result=result, elapsed_s=round(time.perf_counter() - t, 2), computed_at=time.strftime("%Y-%m-%d %H:%M:%S"))
        finally:
            state["running"] = None
        tmp = f.with_suffix(".tmp")
        tmp.write_text(json.dumps(out, ensure_ascii=False), encoding="utf-8")
        os.replace(tmp, f)
        return {**out, "from_cache": False}


def warm_up():
    """Import the solver and let numba compile once, so the first click does not have to wait for it."""
    try:
        with lock:
            import engine
            engine.t2.tsp(engine.t2.FOOT, 1, engine.np.array([10, 11, 12], engine.np.int64))
        state["engine"] = "ready"
    except Exception as e:  # shown on the page through /api/health
        state["engine"], state["error"] = "failed", f"{type(e).__name__}: {e}"


app = FastAPI(title="Two-echelon van-robot routing with modular parcels: reproduction")


@app.get("/api/health")
def health():
    return dict(status="ok", engine=state["engine"], error=state["error"], running=state["running"], version=VERSION)


@app.post("/api/solve")
def solve(p: SolveIn):
    def run():
        import engine
        return engine.solve_case(p.sizes, p.seed, p.rule)
    return cached(f"case_{p.rule}_sizes{p.sizes}_seed{p.seed}", run)


@app.post("/api/pair")
def pair(p: PairIn):
    def run():
        import engine
        return engine.solve_pair(p.group, p.rule)
    return cached(f"pair_{p.rule}_group{p.group}", run)


@app.middleware("http")
async def no_stale_files(request, call_next):
    r = await call_next(request)
    if "/vendor/" not in request.url.path:
        r.headers["Cache-Control"] = "no-cache"
    return r


@app.get("/")
def home():
    return RedirectResponse("/static/index.html")


for folder in ("static", "data", "core", "tests"):
    app.mount(f"/{folder}", StaticFiles(directory=ROOT / folder), name=folder)

threading.Thread(target=warm_up, daemon=True).start()
