# -*- coding: utf-8 -*-
"""Fetch the street geometry of the final strict plan once and store it in static/routes_strict.json (used only for drawing).

Source: routing.openstreetmap.de, the OSRM service the distance matrices came from. One request per robot tour and per van trip,
at least 1.2 s apart. Finished requests are kept, so an interrupted run continues where it stopped; a complete file is never fetched again.
Usage: python scripts/fetch_routes.py
"""
import json, sys, time, urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT, PAUSE = ROOT / "static" / "routes_strict.json", 1.3
URL = "https://routing.openstreetmap.de/routed-{0}/route/v1/{1}/{2}?overview=false&steps=true&geometries=geojson&continue_straight=false"
PROFILE = {"foot": ("foot", "foot"), "car": ("car", "driving")}


def main():
    nodes = {n["id"]: n for n in json.loads((ROOT / "data/nodes.json").read_text(encoding="utf-8"))}
    plan = json.loads((ROOT / "data/rotterdam_plans.json").read_text(encoding="utf-8"))["strict"]["steps"][-1]
    dist = json.loads((ROOT / "core/rotterdam_osrm.json").read_text(encoding="utf-8"))
    jobs = [("foot", [t["dropoff"], *[s["customer"] for s in t["stops"]], t["dropoff"]]) for t in plan["tours"]] + [("car", [0, v["dropoff"], 0]) for v in plan["van_trips"]]
    out = json.loads(OUT.read_text(encoding="utf-8")) if OUT.exists() else {"source": "routing.openstreetmap.de (OSRM), OpenStreetMap contributors", "plan": "strict, final step", "foot": {}, "car": {}}
    todo = [(k, p) for k, p in jobs if any(f"{a}-{b}" not in out[k] for a, b in zip(p, p[1:]))]
    print(f"{len(jobs)} routes, {len(todo)} still to fetch")
    worst = 0.0
    for i, (kind, points) in enumerate(todo, 1):
        url = URL.format(*PROFILE[kind], ";".join(f"{nodes[p]['lon']},{nodes[p]['lat']}" for p in points))
        time.sleep(PAUSE)
        with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "route-geometry-fetch/1.0"}), timeout=30) as r:
            route = json.load(r)
        if route.get("code") != "Ok":
            sys.exit(f"Service answered {route.get('code')}; run again later.")
        for a, b, leg in zip(points, points[1:], route["routes"][0]["legs"]):
            line = [[nodes[a]["lat"], nodes[a]["lon"]]]
            for lon, lat in (c for s in leg["steps"] for c in s["geometry"]["coordinates"]):
                q = [round(lat, 6), round(lon, 6)]
                if q != line[-1]: line.append(q)
            line.append([nodes[b]["lat"], nodes[b]["lon"]])
            out[kind][f"{a}-{b}"] = line
            worst = max(worst, abs(leg["distance"] - dist[kind]["distance_m"][a][b]))
        OUT.write_text(json.dumps(out, separators=(",", ":")), encoding="utf-8")
        if i % 10 == 0 or i == len(todo): print(f"{i}/{len(todo)}", flush=True)
    print(f"Done. Largest difference between a fetched leg and the stored distance matrix: {worst:.1f} m")


if __name__ == "__main__":
    main()
