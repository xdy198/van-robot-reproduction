# -*- coding: utf-8 -*-
"""Build the public web version in docs/ (GitHub Pages) from static/, data/, core/ and tests/. No server is needed to view it.

Usage:  python scripts/build_static.py
Same page code as the local version; <html data-mode="static"> makes it read docs/precomputed/ (see precompute.py) instead of the solver API.
All paths are relative, so it also works under https://user.github.io/repository/.
"""
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DOCS = ROOT / "docs"
COPY = {"static/css": "static/css", "static/js": "static/js", "static/vendor": "static/vendor", "static/routes_strict.json": "static/routes_strict.json", "data": "data", "tests/simulator_vectors.json": "tests/simulator_vectors.json",
        **{f"core/{f}": f"core/{f}" for f in ("simulator.js", "rotterdam_osrm.json", "engine.py", "rotterdam_tables_v2.py")}}   # the pages read the model parameters from the two programs

for folder in ("static", "data", "core", "tests"):
    shutil.rmtree(DOCS / folder, ignore_errors=True)
for src, dst in COPY.items():
    a, b = ROOT / src, DOCS / dst
    b.parent.mkdir(parents=True, exist_ok=True)
    shutil.copytree(a, b) if a.is_dir() else shutil.copy2(a, b)

html = (ROOT / "static/index.html").read_text(encoding="utf-8")
for old, new in (('<html lang="ko">', '<html lang="ko" data-mode="static">'), ('"vendor/', '"static/vendor/'), ('"css/', '"static/css/'), ('"js/', '"static/js/')):
    assert old in html, old
    html = html.replace(old, new)
(DOCS / "index.html").write_text(html, encoding="utf-8", newline="\n")
(DOCS / ".nojekyll").write_text("")
files = [f for f in DOCS.rglob("*") if f.is_file()]
print(f"docs/: {len(files)} files, {sum(f.stat().st_size for f in files) / 1e6:.1f} MB, {len(list((DOCS / 'precomputed').glob('*_*.json')))} precomputed results")
