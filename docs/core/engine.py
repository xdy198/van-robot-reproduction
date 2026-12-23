# -*- coding: utf-8 -*-
"""Runs the reproduced MSGSD algorithm for the web system and returns plain JSON-ready dicts.
Uses rotterdam_tables_v2.py unchanged (it must stay in this folder with rotterdam_osrm.json). Pure Python: numpy, scipy, numba. No Gurobi.

solve_case(sizes=1, seed=3, rule="strict")  full Rotterdam case, 195 customers: the plan after each of the five steps, and the phase log
solve_pair(group=15, rule="strict")         100 customers: best plan without and with splitting (Table 14)
rule: "strict" = Step 3 capacity first; "nearest" = vans by proximity
"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np, rotterdam_tables_v2 as t2
RULE = {"strict": "strict", "nearest": "v1"}
STEPS = ("init", "ref1", "ref2", "ref3", "ref4")

def plan_json(I, b):
    names = {int(c): i for i, c in enumerate(I.custs)}; tours = []; vans = []
    for r, t in enumerate(b["tours"]):
        if not t: continue
        d, order, metres = t; v = int(b["van"][r]); p = d; stops = []
        for c in order: stops.append(dict(customer=int(c), modules=int(b["Q"][r, names[int(c)]]), leg_min=round(float(I.Dfoot[p, c] / I.v * 60), 6))); p = c
        tours.append(dict(robot=r + 1, van=v + 1, dropoff=int(d), start_min=round(float((I.dep0 + I.headway * v + I.Tvan[0, d] + I.t_drop) * 60), 6), stops=stops, return_min=round(float(I.Dfoot[p, d] / I.v * 60), 6), metres=int(metres)))
    for v in sorted({t["van"] for t in tours}):
        d = int(b["sel"][v - 1]); mine = [t for t in tours if t["van"] == v]; go = (I.dep0 + I.headway * (v - 1)) * 60; there = go + I.Tvan[0, d] * 60; off = there + I.t_drop * 60
        vans.append(dict(van=v, dropoff=d, depart_min=round(float(go), 3), arrive_min=round(float(there), 3), leave_min=round(float(off), 3), back_min=round(float(off + I.Tvan[d, 0] * 60), 3), robots=len(mine), modules=sum(s["modules"] for t in mine for s in t["stops"])))
    J = b["J"]; vw = float(I.eta * b["van_m"])
    return dict(cost=round(float(b["cost"]), 6), vans=int(b["vans"]), robots=int(b["robots"]), J2_h=round(float(J[1]), 4), J3_Wh=round(float(J[2]), 3), J4_h=round(float(J[3]), 8), van_Wh=round(vw, 1), robot_Wh=round(float(J[2]) - vw, 1), van_trips=vans, tours=tours)

def _clean(x): return None if x is None or (isinstance(x, float) and x != x) else (x.item() if hasattr(x, "item") else x)

def solve_case(sizes=1, seed=3, rule="strict"):
    I = t2.big(int(sizes)); m = t2.solver(I, int(seed), RULE[rule]); m.solve()
    return dict(rule=rule, sizes=int(sizes), seed=int(seed), customers=[int(c) for c in I.custs], modules=[int(x) for x in I.nmod], steps=[dict(step=s, **plan_json(I, m.snap[s])) for s in STEPS],
                phase_log=[{k: _clean(v) for k, v in p.items()} for p in m.phase_log()])

def solve_pair(group=15, rule="strict"):
    s = 99 + int(group); I = t2.subset(s, 5); out = dict(rule=rule, group=int(group), seed=s, customers=[int(c) for c in I.custs], modules=[int(x) for x in I.nmod])
    for arm, split in (("no_split", False), ("split", True)):
        m = t2.solver(I, s, RULE[rule], max_modules=None if split else 1); out[arm] = plan_json(I, t2.consolidate(m, m.solve(), split, t2.BUDGET, s, RULE[rule]))
    return out

if __name__ == "__main__":
    import time
    t = time.time(); r = solve_case(); print("strict, sizes 1, seed 3:", [p["cost"] for p in r["steps"]], "| expected [11.8613, 11.6235, 11.6235, 11.496, 11.4278]", "| %.1f s" % (time.time() - t))
    t = time.time(); r = solve_pair(4); print("group 4:", r["no_split"]["cost"], r["split"]["cost"], "| expected 10.0678 9.8764", "| %.1f s" % (time.time() - t))
