# -*- coding: utf-8 -*-
"""Solve every combination offered by the static web version with core/engine.py and store the answers in docs/precomputed/.

Usage:  python scripts/precompute.py            all cases and pairs that are not stored yet
        python scripts/precompute.py cases      only solve_case: parcel sets 1-10 x seeds 0-4 x two readings
        python scripts/precompute.py pairs 1 10 only solve_pair for groups 1-10 x two readings
        python scripts/precompute.py index      write index.json from the stored files
elapsed_s is the measured wall time of the solve on the computer that ran this script (numba compilation excluded).
"""
import json, os, platform, sys, time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "docs" / "precomputed"
SIZES, SEEDS, GROUPS, RULES = range(1, 11), range(0, 5), range(1, 21), ("strict", "nearest")


def store(name, compute):
    f = OUT / f"{name}.json"
    if f.exists(): return
    t = time.perf_counter(); result = compute(); dt = time.perf_counter() - t
    tmp = f.with_suffix(".tmp"); tmp.write_text(json.dumps(dict(result=result, elapsed_s=round(dt, 2), computed_at=time.strftime("%Y-%m-%d %H:%M")), separators=(",", ":")), encoding="utf-8"); os.replace(tmp, f)
    print(f"{name}  {dt:.1f} s", flush=True)


def cpu():
    try:
        import winreg
        with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, r"HARDWARE\DESCRIPTION\System\CentralProcessor\0") as k: return " ".join(winreg.QueryValueEx(k, "ProcessorNameString")[0].split())
    except ImportError:
        return platform.processor() or platform.machine()


def index():
    done = {f.stem for f in OUT.glob("*_*.json")}; want = [f"case_{r}_{s}_{k}" for r in RULES for s in SIZES for k in SEEDS] + [f"pair_{r}_{g}" for r in RULES for g in GROUPS]
    missing = [w for w in want if w not in done]
    if missing: sys.exit(f"{len(missing)} results are missing, e.g. {missing[:3]}")
    (OUT / "index.json").write_text(json.dumps(dict(cpu=cpu(), sizes=list(SIZES), seeds=list(SEEDS), groups=list(GROUPS), rules=list(RULES))), encoding="utf-8"); print(f"index.json: {len(want)} results")


if __name__ == "__main__":
    what = sys.argv[1] if len(sys.argv) > 1 else "all"; OUT.mkdir(parents=True, exist_ok=True)
    if what != "index":
        sys.path.insert(0, str(ROOT / "core")); import engine
        engine.solve_case(1, 3, "strict")                       # compile once, so that it is not part of the measured times
        if what in ("all", "cases"):
            for r in RULES:
                for s in SIZES:
                    for k in SEEDS: store(f"case_{r}_{s}_{k}", lambda: engine.solve_case(s, k, r))
        if what in ("all", "pairs"):
            lo, hi = (int(x) for x in sys.argv[2:4]) if len(sys.argv) > 3 else (1, 20)
            engine.solve_pair(4, "strict")
            for g in range(lo, hi + 1):
                for r in RULES: store(f"pair_{r}_{g}", lambda: engine.solve_pair(g, r))
    if what in ("all", "index"): index()
