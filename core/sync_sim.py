"""Discrete-event simulation of the extension: robot-robot and robot-customer synchronization.
Routes and loads stay as MSGSD made them; only their execution is simulated."""
import numpy as np
from numba import njit
R_VAL, R_PROB = (1., 2., 7.), (.5, .4, .1)      # customer response time in minutes (scenario assumption), mean 2
H_MIN = 1.0                                      # handover, minutes: 2 + 1 = the paper's 3 minutes

def pack(I, b):
    """Turn a plan into arrays: stops per robot, planned leg times (h), return leg (h), start time at the drop-off (h)."""
    T = [(r, t) for r, t in enumerate(b["tours"]) if t]; ci = {int(c): i for i, c in enumerate(I.custs)}
    n = len(T); m = max(len(t[1]) for _, t in T); S = np.full((n, m), -1); L = np.zeros((n, m)); back = np.zeros(n); t0 = np.zeros(n); rid = np.zeros(n, int)
    for k, (r, (d, o, _)) in enumerate(T):
        p = d; rid[k] = r; t0[k] = I.dep0 + I.headway * b["van"][r] + I.Tvan[0, d] + I.t_drop
        for j, c in enumerate(o): S[k, j] = ci[int(c)]; L[k, j] = I.Dfoot[p, c] / I.v; p = c
        back[k] = I.Dfoot[p, d] / I.v
    return S, L, back, t0, rid

@njit(cache=True)
def run(S, L, back, t0, rid, X, Z, lead, mode, gather, H):
    """X: response time per customer (h). Z[robot, customer]: travel-time factor. mode 0 = notice at arrival (the paper),
    1 = notice `lead` h before the live ETA, 2 = fixed service time H and no waiting. gather = split orders wait for all robots."""
    n, m = S.shape; N = len(X); INF = 1e18
    need = np.zeros(N, np.int64)
    for r in range(n):
        for j in range(m):
            if S[r, j] >= 0: need[S[r, j]] += 1
    C = np.full(N, INF); first = np.full(N, INF); last = np.full(N, -INF); eta = np.full(N, -INF); going = np.zeros(N, np.int64); here = np.zeros(N, np.int64)
    pos = np.zeros(n, np.int64); note = np.full(n, INF); ev = np.full(n, INF); kind = np.zeros(n, np.int64); arr = np.zeros(n)
    wr = 0.0; wsplit = 0.0; busy = 0.0; served = 0
    dep = t0.copy(); todo = np.ones(n, np.bool_)
    while True:
        for r in range(n):                                        # robots that have just left towards their next stop
            if not todo[r]: continue
            todo[r] = False; j = pos[r]
            if j >= m or S[r, j] < 0: busy += dep[r] + back[r] - t0[r]; ev[r] = INF; note[r] = INF; continue
            c = S[r, j]; e = dep[r] + L[r, j]; ev[r] = dep[r] + L[r, j] * Z[rid[r], c]; kind[r] = 1; note[r] = INF
            going[c] += 1; eta[c] = max(eta[c], e)
            if mode == 1:
                if gather and need[c] > 1:
                    if going[c] == need[c]: note[r] = max(dep[r], eta[c] - lead)
                else: note[r] = max(dep[r], e - lead)
        t = INF; q = -1; what = 0
        for r in range(n):
            if note[r] <= t: t = note[r]; q = r; what = 0
        for r in range(n):
            if ev[r] < t: t = ev[r]; q = r; what = 1
        if q < 0 or t >= INF: break
        c = S[q, pos[q]]
        if what == 0:
            note[q] = INF
            if C[c] >= INF: C[c] = t + X[c]
            continue
        g = gather and need[c] > 1
        if kind[q] == 1:                                          # arrival
            arr[q] = t; here[c] += 1
            if mode == 2: ev[q] = t; kind[q] = 2; continue
            if g and here[c] < need[c]: ev[q] = INF; kind[q] = 3; continue
            if C[c] >= INF: C[c] = t + X[c]
            ev[q] = max(t, C[c]); kind[q] = 2; continue
        for r in range(n):                                        # handover starts
            if r == q or (g and kind[r] == 3 and pos[r] < m and S[r, pos[r]] == c):
                w = t - arr[r]; wr += w; served += 1
                if need[c] > 1: wsplit += w
                first[c] = min(first[c], t); last[c] = max(last[c], t); dep[r] = t + H; pos[r] += 1; kind[r] = 0; ev[r] = INF; note[r] = INF; todo[r] = True
    wc = 0.0; gap = 0.0; wmax = 0.0
    for c in range(N):
        gap += last[c] - first[c]
        if mode != 2: wc += last[c] - C[c]
    return last.sum(), gap, wr, wc, busy / n, wsplit, float(served - need.sum())

def scenarios(N, cv, seed, n, prob=R_PROB, val=R_VAL, robots=60):
    """Common random numbers: the same draws serve every plan and policy of a group."""
    g = np.random.default_rng([2026, seed]); X = g.choice(np.array(val), size=(n, N), p=np.array(prob)) / 60; z = g.standard_normal((n, robots, N)); s2 = np.log(1 + cv * cv)
    return X, np.exp(z * s2 ** .5 - s2 / 2)
def simulate(I, b, sc, lead=0., mode=0, gather=False, H=H_MIN):
    """Mean over scenarios: fleet, J2 (h), J3 (Wh), J4 (h), robot wait and customer wait (min per order), robot tour (min), wait at split orders (min)."""
    P = pack(I, b); X, Z = sc; N = len(I.custs); H = 3. if mode == 2 else H
    o = np.array([run(*P, X[k], Z[k], lead / 60, mode, gather, H / 60) for k in range(len(X))]); assert (o[:, 6] == 0).all(), "a robot never finished"
    a = o.mean(0); return dict(fleet=b["vans"] + b["robots"], J2=a[0], J3=b["J"][2], J4=a[1], rwait=a[2] * 60 / N, cwait=a[3] * 60 / N, tour=a[4] * 60, wsplit=a[5] * 60)
def cost(r, w4=10.): return .1 * r["fleet"] + 1e-3 * r["J2"] + 1e-4 * r["J3"] + w4 * r["J4"]
