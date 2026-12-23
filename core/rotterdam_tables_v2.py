# -*- coding: utf-8 -*-
"""
复现论文 Table 7, 8, 9, 11, 12, 13, 14 -- 第 2 版 (v2): 更严格地按照原文的步骤。第 1 版 rotterdam_tables.py 保留不变, 用作对照。
论文: Shahedi, Saeednia, Sacco, Transportation Research Part E 218 (2027) 105419

用法: 和 rotterdam_osrm.json 放在同一个文件夹 -> 用 IDLE 打开 -> Run -> Run Module (只用 Python, 不需要 Gurobi, 约 10-30 分钟, 会一直显示进度)
随机种子、包裹大小、路网距离都与第 1 版相同。没有为了接近论文的数字而调整任何参数。

只想跑某几张表: 把下面的 TABLES 改成例如 [13, 14]。

与第 1 版相比改了什么:
  1. 初始阶段可以严格按 Step 3 "容量优先" 装车, 不再提前使用就近分配
  2. 记录每个阶段的候选解数、可行解数、接受次数和成本变化
  3. 阶段 4 每次随机交换一部分外区包裹
  4. Table 14 两边使用同一套流程和计算上限, 机器人减少后重新优化货车
  5. Table 13 每辆货车最多 8 台机器人, 两种模式使用相同的计时口径
  6. 能耗分成货车和机器人两部分
  7. 种子、包裹大小和路网距离不变
  8. 输出逐算例 CSV、阶段日志和可行性检查

两种读法都计算, 都报告:
  strict  严格版: 初始解按 Step 3 的"容量优先"逐辆装满货车, 不看距离; 装不下的包裹给列表中第一台有空位的机器人; 阶段 4 每次随机交换一部分外区包裹
  v1      第 1 版: 初始解就按距离就近分配货车; 装不下的包裹给最近的机器人; 阶段 4 一次交换全部外区包裹
"""
TABLES = [13, 8, 9, 12, 14]      # 9 包含 Table 7; 12 包含 Table 11
import csv, functools, glob, itertools, json, math, os, platform, subprocess, sys, time
def need(name):
    try: __import__(name)
    except ImportError:
        print("正在安装", name, "..."); subprocess.check_call([sys.executable, "-m", "pip", "install", name])
for _p in ("numpy", "scipy", "numba"): need(_p)
import numpy as np
from numba import njit
from scipy import stats
from scipy.optimize import linear_sum_assignment

HERE = os.path.dirname(os.path.abspath(__file__)); LOG = open(os.path.join(HERE, "v2_log.txt"), "w", encoding="utf-8")
def say(*a):
    s = " ".join(str(x) for x in a); print(s); LOG.write(s + "\n"); LOG.flush()

# ---------- 1. 数据: 鹿特丹的真实路网距离 ----------------------------------------
def find(name):
    home = os.path.expanduser("~"); c = [os.path.join(HERE, name)]
    for d in (HERE, os.path.dirname(HERE), os.path.join(home, "Desktop"), os.path.join(home, "Downloads"), os.path.join(home, "OneDrive", "Desktop")):
        c += [os.path.join(d, name)] + glob.glob(os.path.join(d, "*", name))
    for f in c:
        if os.path.exists(f): return f
    raise SystemExit("找不到 " + name + "。请把它和本脚本放在同一个文件夹, 再运行一次。")
O = json.load(open(find("rotterdam_osrm.json")))
FOOT = np.array(O["foot"]["distance_m"], float); CAR = np.array(O["car"]["distance_m"], float); TCAR = np.array(O["car"]["duration_s"], float) / 3600
LL = np.array(O["points"]); xy = np.c_[np.radians(LL[:, 0]) * np.cos(np.radians(51.915)), np.radians(LL[:, 1])] * 6371000; xy -= xy[0]
drops = np.arange(1, 10); custs = np.arange(10, 205)

# ---------- 2. MSGSD 算法 (论文第 4.1 节) ------------------------------------------
@njit
def tsp(D, depot, custs):
    """Exact shortest tour depot -> custs -> depot (Held-Karp)."""
    n = len(custs); order = np.zeros(n, np.int64)
    if n == 1:
        order[0] = custs[0]; return D[depot, custs[0]] + D[custs[0], depot], order
    full = 1 << n; INF = 1e18
    C = np.full((full, n), INF); P = np.full((full, n), -1, np.int64)
    for j in range(n): C[1 << j, j] = D[depot, custs[j]]
    for S in range(1, full):
        for j in range(n):
            c = C[S, j]
            if c >= INF: continue
            for k in range(n):
                if S & (1 << k): continue
                v = c + D[custs[j], custs[k]]; T = S | (1 << k)
                if v < C[T, k]: C[T, k] = v; P[T, k] = j
    best = INF; bj = 0
    for j in range(n):
        v = C[full - 1, j] + D[custs[j], depot]
        if v < best: best = v; bj = j
    S = full - 1; j = bj
    for i in range(n - 1, -1, -1):
        order[i] = custs[j]; pj = P[S, j]; S ^= (1 << j); j = pj
    return best, order

class Instance:
    def __init__(s, xy, Dfoot, Dvan, Tvan, drops, custs, nmod, n_vans=9, van_cap=8, n_robots=60, rob_cap=10,
                 alpha=(0.1, 1e-3, 1e-4, 10.0), eta=0.310, rho=0.050, v_robot=3.7, t_drop=1.2, t_serv=3.0,
                 dep0=8.0, headway=1.0):
        s.xy, s.Dfoot, s.Dvan, s.Tvan = map(np.asarray, (xy, Dfoot, Dvan, Tvan))   # m, m, m, hours
        s.drops, s.custs, s.nmod = np.asarray(drops), np.asarray(custs), np.asarray(nmod)
        s.n_vans, s.van_cap, s.n_robots, s.rob_cap = n_vans, van_cap, n_robots, rob_cap
        s.alpha, s.eta, s.rho, s.v = alpha, eta, rho, v_robot * 1000
        s.t_drop, s.t_serv, s.dep0, s.headway = t_drop / 60, t_serv / 60, dep0, headway
        s._cache = {}
    def tour(s, d, cs):
        key = (d, cs)
        t = s._cache.get(key)
        if t is None:
            L, o = tsp(s.Dfoot, d, np.array(cs, np.int64))
            best = None                       # ASSUMPTION: of the two directions take the one that delivers earlier
            for oo in (o, o[::-1]):
                p = d; tt = 0.0; arr = {}
                for c in oo:
                    tt += s.Dfoot[p, c] / s.v; arr[int(c)] = tt; tt += s.t_serv; p = c
                Lx = s.Dfoot[d, oo[0]] + sum(s.Dfoot[a, b] for a, b in zip(oo[:-1], oo[1:])) + s.Dfoot[oo[-1], d]
                k = (round(Lx, 3), sum(arr.values()))
                if best is None or k < best[0]: best = (k, float(Lx), arr, [int(c) for c in oo])
            t = best[1:]; s._cache[key] = t
        return t

def kmedoids(D, k, rng, n_init=4, iters=60):
    best = None; n = len(D)
    for _ in range(n_init):
        med = [int(rng.integers(n))]; d = D[:, med[0]].copy()
        while len(med) < k:
            p = d ** 2; p = p / p.sum(); m = int(rng.choice(n, p=p)); med.append(m); d = np.minimum(d, D[:, m])
        med = np.array(med)
        for _ in range(iters):
            lab = D[:, med].argmin(1); lab[med] = np.arange(k); new = med.copy()
            for c in range(k):
                I = np.where(lab == c)[0]; new[c] = I[D[np.ix_(I, I)].sum(1).argmin()]
            if (new == med).all(): break
            med = new
        cost = D[np.arange(n), med[lab]].sum()
        if best is None or cost < best[0]: best = (cost, lab.copy())
    return best[1]

class MSGSD:
    def __init__(s, inst, seed=0, max_modules=None, van_rule="proximity", order_rule="score"):
        s.I, s.rng, s.van_rule, s.order_rule = inst, np.random.default_rng(seed), van_rule, order_rule
        s.split_ok = max_modules is None or max_modules > 1
        s.D = inst.Dfoot[np.ix_(inst.custs, inst.custs)]; s.D = (s.D + s.D.T) / 2
        s.pos = inst.xy[inst.custs]; s.dpos = inst.xy[inst.drops]
        s.trace = []; s.neval = 0
    # -- Step 1: modules to robots. One home robot per cluster; overflow goes to the nearest robot with room.
    def load(s, lab, k):
        I = s.I; F = len(I.custs); Q = np.zeros((k, F), int); free = np.full(k, I.rob_cap); bary = s.bary(lab, k); left = []
        for c in range(k):
            J = np.where(lab == c)[0]; J = J[np.argsort(((s.pos[J] - bary[c]) ** 2).sum(1))]
            for f in J:                                        # ASSUMPTION: parcels nearest the barycenter first, kept whole
                if I.nmod[f] <= free[c]: Q[c, f] = I.nmod[f]; free[c] -= I.nmod[f]
                else: left.append(f)
        left.sort(key=lambda f: -I.nmod[f]); rest = []
        for f in left:
            R = np.where(free >= I.nmod[f])[0]
            if len(R): r = R[((bary[R] - s.pos[f]) ** 2).sum(1).argmin()]; Q[r, f] = I.nmod[f]; free[r] -= I.nmod[f]
            else: rest.append(f)
        for f in rest:                                         # no robot can take it whole
            if s._make_room(Q, free, f, bary): continue        # ASSUMPTION: exchange whole parcels first (the paper starts at J4 = 0)
            if not s.split_ok: return None
            need = I.nmod[f]                                   # then split it over the nearest robots with room
            for r in np.argsort(((bary - s.pos[f]) ** 2).sum(1)):
                t = min(need, free[r])
                if t: Q[r, f] += t; free[r] -= t; need -= t
                if not need: break
            if need: return None
        return Q
    def _make_room(s, Q, free, f, bary):
        """Merge free space on one robot by exchanging whole parcels, cheapest detour first."""
        nm = s.I.nmod; need = nm[f]; k = len(free); dist = lambda r, g: math.dist(bary[r], s.pos[g])
        for r in np.argsort(((bary - s.pos[f]) ** 2).sum(1))[:15]:
            q0, f0 = Q.copy(), free.copy()
            while free[r] < need:
                best = None
                for q in np.where(free > 0)[0]:
                    if q == r: continue
                    for g in np.where(Q[r] > 0)[0]:
                        if Q[r, g] != nm[g]: continue
                        for h in [-1] + [h for h in np.where(Q[q] > 0)[0] if Q[q, h] == nm[h]]:
                            gain = nm[g] - (nm[h] if h >= 0 else 0)
                            if gain <= 0 or gain > free[q]: continue
                            c = dist(q, g) - dist(r, g) + (dist(r, h) - dist(q, h) if h >= 0 else 0); c /= gain
                            if best is None or c < best[0]: best = (c, q, g, h, gain)
                if best is None: break
                _, q, g, h, gain = best
                Q[r, g] = 0; Q[q, g] = nm[g]
                if h >= 0: Q[q, h] = 0; Q[r, h] = nm[h]
                free[r] += gain; free[q] -= gain
            if free[r] >= need: Q[r, f] = need; free[r] -= need; return True
            Q[:], free[:] = q0, f0
        return False
    # -- Step 2
    def bary(s, lab, k): return np.array([s.pos[lab == c].mean(0) for c in range(k)])
    # -- Steps 2-6 for a given clustering and loading
    def core(s, lab, k, Q=None, nv=None, near=None):
        I = s.I; s.neval += 1; near = s.van_rule == "proximity" if near is None else near
        if Q is None: Q = s.load(lab, k)
        if Q is None: return None
        B = s.bary(lab, k); nv = nv or math.ceil(k / I.van_cap)
        if nv > I.n_vans: return None
        # Step 4: composite score = van energy to the drop-off + robot energy from it to all barycenters
        Rd = np.sqrt(((s.dpos[:, None] - B[None]) ** 2).sum(2))
        score = I.eta * I.Dvan[0, I.drops] + I.rho * Rd.sum(1)
        if s.order_rule == "literal": sel = np.argsort(score)[:nv]
        else: sel = s.pick(score, Rd, nv, k)
        cap = np.full(nv, I.van_cap); cap[-1] = min(I.van_cap, max(1, k - I.van_cap * (nv - 1)))
        if cap.sum() < k: return None
        if not near: van = np.repeat(np.arange(nv), cap)[:k]                 # Step 3 read literally
        else: van = s.fill(Rd[sel], nv, k)
        sol = s.evaluate(Q, van, sel, lab, k, nv); sol["near"] = near; return sol
    def pick(s, score, Rd, nv, k): return np.argsort(score)[:nv]
    def fill(s, R, nv, k):
        cap = s.I.van_cap; full = k // cap if nv == math.ceil(k / cap) else 0
        slots = np.repeat(np.arange(nv), cap); cost = R[slots].T.copy()
        if nv == math.ceil(k / cap):                           # vans filled completely, the last one takes the rest
            keep = np.arange(len(slots)) < k; slots = slots[keep]; cost = cost[:, keep]
        r, c = linear_sum_assignment(cost); van = np.zeros(k, int); van[r] = slots[c]; return van
    def evaluate(s, Q, van, sel, lab, k, nv):
        I = s.I; F = Q.shape[1]; first = np.full(F, np.inf); last = np.full(F, -np.inf); km = 0.0; tours = []
        used = sorted(set(int(v) for v in van[Q.sum(1) > 0]))
        for r in range(k):
            fs = np.where(Q[r] > 0)[0]
            if not len(fs): tours.append(None); continue
            v = van[r]; d = int(I.drops[sel[v]]); t0 = I.dep0 + I.headway * v + I.Tvan[0, d] + I.t_drop
            L, arr, order = I.tour(d, tuple(int(x) for x in I.custs[fs])); km += L; tours.append((d, order, L))
            t = np.array([arr[int(x)] for x in I.custs[fs]]) + t0
            first[fs] = np.minimum(first[fs], t); last[fs] = np.maximum(last[fs], t)
        vkm = sum(I.Dvan[0, I.drops[sel[v]]] + I.Dvan[I.drops[sel[v]], 0] for v in used)
        nr = int((Q.sum(1) > 0).sum()); J = (len(used) + nr, last.sum(), I.eta * vkm + I.rho * km, (last - first).sum())
        return dict(cost=float(sum(a * j for a, j in zip(I.alpha, J))), J=tuple(float(j) for j in J), vans=len(used), robots=nr, Q=Q, van=van,
                    sel=I.drops[sel], lab=lab.copy(), k=k, nv=nv, tours=tours, last=last, first=first, van_m=float(vkm), rob_m=float(km))
    def note(s, phase, sol, best): s.trace.append((phase, sol["cost"] if sol else None, best["cost"]) + best["J"])
    def solve(s, phases=(1, 2, 3, 4), it3=8, it4=500):
        I = s.I; T = {}; snap = {}; t = time.perf_counter(); k0 = math.ceil(I.nmod.sum() / I.rob_cap); best = None; k = k0
        while best is None:
            best = s.core(kmedoids(s.D, k, s.rng), k); k += best is None
            if k > I.n_robots: raise RuntimeError("no feasible start")
        T["init"] = time.perf_counter() - t; snap["init"] = best; s.note(0, best, best)
        def tick(n): snap[n] = best; T[n] = time.perf_counter() - t
        t = time.perf_counter()
        if 1 in phases:
            for k in range(best["k"] + 1, I.n_robots + 1):
                c = s.core(kmedoids(s.D, k, s.rng), k)
                if c and c["cost"] <= best["cost"]: best = c
                s.note(1, c, best)
        tick("ref1"); t = time.perf_counter()
        if 2 in phases:
            for nv in range(best["nv"] + 1, I.n_vans + 1):
                c = s.core(best["lab"], best["k"], best["Q"], nv, True)   # the paper: robots reassigned by proximity
                if c and c["cost"] <= best["cost"]: best = c
                s.note(2, c, best)
        tick("ref2"); t = time.perf_counter()
        if 3 in phases:
            for _ in range(it3):
                for c0 in range(best["k"]):
                    lab = best["lab"].copy(); J = np.where(lab == c0)[0]
                    if len(J) < 2: continue
                    B = s.bary(lab, best["k"]); w = J[((s.pos[J] - B[c0]) ** 2).sum(1).argmax()]
                    dd = ((B - s.pos[w]) ** 2).sum(1); dd[c0] = np.inf; lab[w] = dd.argmin()
                    c = s.core(lab, best["k"], None, best["nv"], best["near"])
                    if c and c["cost"] < best["cost"]: best = c
                    s.note(3, c, best)
        tick("ref3"); t = time.perf_counter()
        if 4 in phases:
            for _ in range(it4):
                c = s.swap(best)
                if c and c["cost"] < best["cost"]: best = c
                s.note(4, c, best)
        tick("ref4"); s.time, s.snap = T, snap
        return best
    def swap(s, b):
        Q = b["Q"]; lab = b["lab"]; k = b["k"]
        nd = [np.where((Q[r] > 0) & (lab != r))[0] for r in range(k)]; multi = [r for r in range(k) if len(nd[r])]
        if len(multi) < 2: return None
        a, c = s.rng.choice(multi, 2, replace=False)
        def give(r, o):                                        # prefer modules of the other robot's home cluster
            h = [f for f in nd[r] if lab[f] == o]; return h if h else [int(s.rng.choice(nd[r]))]
        ga, gc = give(a, c), give(c, a); Q = Q.copy()
        for f in ga: q = Q[a, f]; Q[a, f] = 0; Q[c, f] += q
        for f in gc:
            if f in ga: continue
            q = Q[c, f]; Q[c, f] = 0; Q[a, f] += q
        if Q[a].sum() > s.I.rob_cap or Q[c].sum() > s.I.rob_cap: return None
        return s.core(lab, k, Q, b["nv"], b["near"])

def modules(n, total, rng, mx=4):
    """ASSUMPTION: sizes uniform on 1..mx, then nudged at random until they sum to the paper's total."""
    m = rng.integers(1, mx + 1, n)
    while m.sum() != total:
        i = rng.integers(n); step = 1 if m.sum() < total else -1
        if 1 <= m[i] + step <= mx: m[i] += step
    return m

def subset(seed, cap):
    """从 195 个客户中随机抽取 100 个。"""
    J = np.sort(np.random.default_rng(1000 + seed).choice(195, 100, replace=False)); nm = modules(195, 505, np.random.default_rng(1))
    return Instance(xy, FOOT, CAR, TCAR, drops, custs[J], nm[J], rob_cap=cap)

class MSGSD2(MSGSD):
    def __init__(s, inst, seed=0, max_modules=None, van_rule="capacity", overflow="first", swap_rule="subset"):
        super().__init__(inst, seed, max_modules, "proximity" if van_rule == "proximity" else "index"); s.overflow, s.swap_rule = overflow, swap_rule; s.why = {}
    def load(s, lab, k):
        if s.overflow == "nearest": return super().load(lab, k)
        I = s.I; F = len(I.custs); Q = np.zeros((k, F), int); free = np.full(k, I.rob_cap); bary = s.bary(lab, k); left = []
        for c in range(k):
            J = np.where(lab == c)[0]; J = J[np.argsort(((s.pos[J] - bary[c]) ** 2).sum(1))]
            for f in J:
                if I.nmod[f] <= free[c]: Q[c, f] = I.nmod[f]; free[c] -= I.nmod[f]
                else: left.append(f)
        left.sort(key=lambda f: -I.nmod[f]); rest = []
        for f in left:
            R = np.where(free >= I.nmod[f])[0]
            if len(R): Q[R[0], f] = I.nmod[f]; free[R[0]] -= I.nmod[f]
            else: rest.append(f)
        for f in rest:
            if s._make_room(Q, free, f, bary): continue          # keeps parcels whole, as the paper starts at J4 = 0
            if not s.split_ok: return None
            need = I.nmod[f]
            for r in range(k):
                t = min(need, free[r])
                if t: Q[r, f] += t; free[r] -= t; need -= t
                if not need: break
            if need: return None
        return Q
    def swap(s, b):
        if s.swap_rule == "all": return super().swap(b)
        Q = b["Q"]; lab = b["lab"]; k = b["k"]; say = lambda w: s.why.__setitem__(w, s.why.get(w, 0) + 1)
        nd = [np.where((Q[r] > 0) & (lab != r))[0] for r in range(k)]; multi = [r for r in range(k) if len(nd[r])]
        if len(multi) < 2: say("fewer than 2 multi-cluster robots"); return None
        a, c = s.rng.choice(multi, 2, replace=False)
        def give(r, o):
            h = np.array([f for f in nd[r] if lab[f] == o], int); h = h if len(h) else nd[r]
            return s.rng.choice(h, int(s.rng.integers(1, len(h) + 1)), replace=False)
        ga, gc = give(a, c), give(c, a); Q = Q.copy()
        for f in ga: q = Q[a, f]; Q[a, f] = 0; Q[c, f] += q
        for f in gc:
            if f in ga: continue
            q = Q[c, f]; Q[c, f] = 0; Q[a, f] += q
        if Q[a].sum() > s.I.rob_cap or Q[c].sum() > s.I.rob_cap: say("over capacity"); return None
        say("evaluated"); return s.core(lab, k, Q, b["nv"], b["near"])
    def phase_log(s):
        """Per phase: candidates tried, feasible, accepted, cost before and after, best rejected candidate."""
        o = []; prev = s.trace[0][2]
        for p in (1, 2, 3, 4):
            T = [t for t in s.trace if t[0] == p]; c0 = prev; acc = 0; rej = []
            for t in T:
                if t[1] is not None:
                    if t[1] < prev - 1e-12: acc += 1
                    elif t[1] > prev + 1e-12: rej.append(t[1] - prev)
                prev = t[2]
            o.append(dict(phase=p, tried=len(T), feasible=sum(t[1] is not None for t in T), accepted=acc, cost_before=c0, cost_after=prev, change_pct=100 * (prev / c0 - 1), closest_rejected=min(rej) if rej else np.nan))
        return o

RULES = {"strict": ("capacity", "first", "subset"), "v1": ("proximity", "nearest", "all")}
def solver(I, seed, rule, **k): v, o, w = RULES[rule]; return MSGSD2(I, seed=seed, van_rule=v, overflow=o, swap_rule=w, **k)
def big(sizes): return Instance(xy, FOOT, CAR, TCAR, drops, custs, modules(195, 505, np.random.default_rng(sizes)))
def ci(v):
    v = np.asarray(v, float); h = stats.t.ppf(.975, len(v) - 1) * v.std(ddof=1) / math.sqrt(len(v)); return v.mean(), v.mean() - h, v.mean() + h
FILES = {}
def put(name, **row): FILES.setdefault(name, []).append(row)
def save():
    for n, R in FILES.items():
        H = list(dict.fromkeys(k for r in R for k in r))
        with open(os.path.join(HERE, n + ".csv"), "w", newline="", encoding="utf-8-sig") as g: w = csv.DictWriter(g, H); w.writeheader(); w.writerows({k: round(x, 5) if isinstance(x, float) else x for k, x in r.items()} for r in R)
def title(t): say("\n" + "=" * 100 + "\n" + t + "\n" + "=" * 100)

# ---------- 可行性检查: 从路线重新计算一遍全部约束和成本, 不使用算法内部的数值 ---------------
BAD = [0]
def check(I, b, table, name, whole=False):
    Q, van, sel = b["Q"], b["van"], [int(x) for x in b["sel"]]; ids = [int(c) for c in I.custs]; act = [r for r in range(len(Q)) if Q[r].sum() > 0]; used = sorted({int(van[r]) for r in act})
    t1, t2, robot_m = {}, {}, 0.0; ok_route = True
    for r in act:
        d, order, _ = b["tours"][r]; v = int(van[r]); ok_route &= d == sel[v] and sorted(order) == sorted(ids[f] for f in np.where(Q[r] > 0)[0]); p = d; t = I.dep0 + I.headway * v + I.Tvan[0, d] + I.t_drop
        for c in order: t += I.Dfoot[p, c] / I.v; t1[c] = min(t1.get(c, 1e9), t); t2[c] = max(t2.get(c, -1e9), t); robot_m += I.Dfoot[p, c]; t += I.t_serv; p = c
        robot_m += I.Dfoot[p, d]
    van_m = sum(I.Dvan[0, sel[v]] + I.Dvan[sel[v], 0] for v in used); J = (len(used) + len(act), sum(t2.values()), I.eta * van_m + I.rho * robot_m, sum(t2[c] - t1[c] for c in t2)); cost = sum(a * j for a, j in zip(I.alpha, J))
    T = dict(all_modules_delivered=bool((Q.sum(0) == I.nmod).all()), robot_capacity=bool(Q.sum(1).max() <= I.rob_cap), robots_per_van=bool(max(sum(int(van[r]) == v for r in act) for v in used) <= I.van_cap), fleet_limit=bool(len(used) <= I.n_vans and len(act) <= I.n_robots),
             one_van_per_dropoff=len({sel[v] for v in used}) == len(used), routes_match_loads=bool(ok_route), every_customer_served=len(t2) == len(ids), no_split=bool((Q > 0).sum(0).max() == 1) if whole else "not required", cost_recomputed=bool(abs(cost - b["cost"]) < 1e-6))
    good = all(x is True for x in T.values() if x != "not required"); BAD[0] += not good; put("v2_feasibility", table=table, solution=name, feasible=good, **T); return good

# ---------- Table 7 / 9 -----------------------------------------------------------
STEP = ("init", "ref1", "ref2", "ref3", "ref4"); PCOST = (11.5795, 11.5395, 11.5395, 11.2587, 11.0668); PJ3 = (35267.64, 33525.02, 33525.02, 31191.715, 29322.635); PJ2 = (2252.73, 2287.02, 2287.02, 2239.51, 2234.58)
def table9():
    title("Table 7 / 9  鹿特丹完整案例: 10 种包裹大小 x 2 个起点, 两种读法使用相同的种子"); M = {}
    for rule in RULES:
        S = []; L = []
        for ms in range(1, 11):
            for seed in (0, 1):
                I = big(ms); m = solver(I, seed, rule); b = m.solve(); check(I, b, "7/9", "%s sizes%d seed%d" % (rule, ms, seed)); S.append([]); say("[%s] 包裹大小 %2d, 起点 %d: 初始 %.4f -> 最终 %.4f (货车 %d, 机器人 %d)" % (rule, ms, seed, m.snap["init"]["cost"], b["cost"], b["vans"], b["robots"]))
                for n in STEP:
                    c = m.snap[n]; r = dict(cost=c["cost"], vans=c["vans"], robots=c["robots"], J2_h=c["J"][1], J3_Wh=c["J"][2], J4_h=c["J"][3], van_km=c["van_m"] / 1000, robot_km=c["rob_m"] / 1000, van_Wh=I.eta * c["van_m"], robot_Wh=I.rho * c["rob_m"]); S[-1].append(list(r.values())); put("v2_table9_runs", rule=rule, sizes=ms, seed=seed, step=n, **r)
                for p in m.phase_log(): put("v2_phase_log", table="7/9", rule=rule, case="sizes%d seed%d" % (ms, seed), **p); L.append(list(p.values()))
        A = np.array(S); m0 = A.mean(0); M[rule] = A; L = np.array(L).reshape(20, 4, -1)
        say("\n[%s]  %-16s" % (rule, "") + "".join("%11s" % x for x in ("初始", "阶段1", "阶段2", "阶段3", "阶段4", "总变化")))
        for k, n, pp in ((0, "综合成本", PCOST), (1, "货车数", None), (2, "机器人数", None), (3, "J2 时间 h", PJ2), (4, "J3 能耗 Wh", PJ3), (8, "  货车能耗 Wh", None), (9, "  机器人能耗 Wh", None), (6, "  货车里程 km", None), (7, "  机器人里程 km", None)):
            v = m0[:, k]; say("  %-20s" % n + "".join("%12.2f" % x for x in v) + "%10.2f%%" % (100 * (v[-1] / v[0] - 1)))
            if pp: say("  %-20s" % "    论文" + "".join("%12.2f" % x for x in pp) + "%10.2f%%" % (100 * (pp[-1] / pp[0] - 1)))
        say("  J4 间隔: 全部 %d 次运行最大 %.4f 小时, 论文 0, 绝对差 %.4f 小时" % (len(A), A[:, 4, 5].max(), A[:, 4, 5].max()))
        say("  各阶段 (20 次平均)      候选解   可行解  接受次数  成本变化   最接近被接受的候选还差")
        for p in range(4): q = np.nanmean(L[:, p], 0); say("    阶段 %d %19.1f %8.1f %8.1f %9.3f%% %14.4f" % (p + 1, q[1], q[2], q[3], q[6], q[7]))
    say("\n与论文的差异      初始成本    最终成本    初始能耗    最终能耗")
    for rule in RULES:
        m0 = M[rule].mean(0); say("  %-12s %9.2f%% %10.2f%% %10.2f%% %10.2f%%" % (rule, 100 * (m0[0, 0] / PCOST[0] - 1), 100 * (m0[4, 0] / PCOST[4] - 1), 100 * (m0[0, 4] / PJ3[0] - 1), 100 * (m0[4, 4] / PJ3[4] - 1)))

# ---------- Table 8 ---------------------------------------------------------------
def table8():
    title("Table 8  货车装载表: 两种读法各取一次运行 (包裹大小 1, 起点 3)")
    for rule in RULES:
        I = big(1); b = solver(I, 3, rule).solve(); check(I, b, "8", rule); say("\n[%s] 成本 %.4f\n%-8s %-10s %-8s %6s %6s   %s" % (rule, b["cost"], "货车", "投放点", "到达", "机器人", "模块", "机器人编号 (模块数)"))
        for v in range(b["nv"]):
            R = [r for r in range(b["k"]) if b["van"][r] == v and b["Q"][r].sum() > 0]
            if not R: continue
            d = int(b["sel"][v]); t = int(round((I.dep0 + I.headway * v + I.Tvan[0, d]) * 60)); L = [int(b["Q"][r].sum()) for r in R]; tx = " ".join("%d(%d)" % (r + 1, q) for r, q in zip(R, L)); at = "%02d:%02d" % (t // 60, t % 60)
            say("Van %d    仓库->D%d  %s %8d %8d   %s" % (v + 1, d, at, len(R), sum(L), tx)); put("v2_table8", rule=rule, van=v + 1, drop_off="D%d" % d, arrival=at, robots=len(R), modules=sum(L), robot_loads=tx)
    say("\n论文: 7 辆货车, 前 6 辆各 8 台机器人, 最后一辆 4 台; 各车 80 75 77 78 77 80 38 个模块; 到达时间为发车后 3 5 4 7 7 7 3 分钟")

# ---------- Table 11 / 12 ---------------------------------------------------------
PAPER12 = {(1,): .49, (2,): .37, (3,): 1.13, (4,): 1.29, (1, 2): .65, (1, 3): 1.17, (1, 4): 1.05, (2, 3): 1.12, (2, 4): 1.08, (3, 4): 2.92, (1, 2, 3): 1.28, (1, 2, 4): .94, (1, 3, 4): 2.92, (2, 3, 4): 2.92}
def table12():
    title("Table 11 / 12  消融实验: 10 组随机客户, 每组 100 个, 机器人容量 10"); LL = {}
    for rule in RULES:
        R = {}
        for i in range(10):
            I = subset(500 + i, 10)
            for off in [()] + list(PAPER12):
                m = solver(I, i, rule); b = m.solve(tuple(p for p in (1, 2, 3, 4) if p not in off)); nm = "+".join(map(str, off)) or "none"; R[i, off] = b["cost"]; check(I, b, "12", "%s inst%d without %s" % (rule, i + 1, nm))
                put("v2_table12_runs", rule=rule, instance=i + 1, without=nm, cost=b["cost"], vans=b["vans"], robots=b["robots"], J2_h=b["J"][1], J3_Wh=b["J"][2], J4_h=b["J"][3], van_Wh=I.eta * b["van_m"], robot_Wh=I.rho * b["rob_m"], loss_pct=100 * (b["cost"] / R[i, ()] - 1))
                if not off:
                    for p in m.phase_log(): put("v2_phase_log", table="12", rule=rule, case="instance%d" % (i + 1), **p)
            say("[%s] 第 %2d 组: 完整算法成本 %.4f, 15 种配置已完成" % (rule, i + 1, R[i, ()]))
        say("[%s] 正在用不同的随机种子重复计算, 请稍等 ..." % rule); LL[rule] = {o: np.array([100 * (R[i, o] / R[i, ()] - 1) for i in range(10)]) for o in PAPER12}; f = np.array([R[i, ()] for i in range(10)])
        # 随机性: 同一算例只换随机种子, 成本会差多少
        N = np.array([[solver(subset(500 + i, 10), 100 * (j + 1) + i, rule).solve()["cost"] for j in range(5)] for i in range(10)]); nz = 100 * (N / N.mean(1, keepdims=True) - 1); sd = math.sqrt((N.var(1, ddof=1) / N.mean(1) ** 2).mean()) * 100
        for i in range(10):
            for j in range(5): put("v2_seed_noise", rule=rule, instance=i + 1, seed=100 * (j + 1) + i, cost=N[i, j], deviation_pct=nz[i, j])
        s = LL[rule][(3, 4)] - LL[rule][(3,)] - LL[rule][(4,)]; m, a, b = ci(s)
        say("[%s] 完整算法平均成本 %.3f (标准差 %.3f), 论文 5.49 (0.32)。只换随机种子时, 单次成本的标准差为 %.2f%%" % (rule, f.mean(), f.std(ddof=1), sd))
        say("[%s] 协同作用 (3+4) - (3) - (4) = %.2f 个百分点, 95%% 置信区间 [%.2f, %.2f], %d/10 组大于 0; 论文 0.50" % (rule, m, a, b, (s > 0).sum())); put("v2_table12_synergy", rule=rule, synergy_pct_points=m, ci_low=a, ci_high=b, positive=int((s > 0).sum()), seed_sd_pct=sd)
    say("\n成本上升 (%%)  %-10s %24s %24s %8s" % ("去掉的阶段", "strict [95% 置信区间]", "v1 [95% 置信区间]", "论文"))
    for o in PAPER12:
        q = {r: ci(LL[r][o]) for r in RULES}; say("              %-12s" % "+".join(map(str, o)) + "".join("%10.2f [%5.2f,%5.2f]" % q[r] for r in RULES) + "%10.2f" % PAPER12[o])
        put("v2_table12_summary", without="+".join(map(str, o)), **{r + k: q[r][j] for r in RULES for j, k in enumerate(("_mean", "_low", "_high"))}, paper=PAPER12[o])

# ---------- Table 13 --------------------------------------------------------------
def table13():
    title("Table 13  只用货车 与 1 辆货车 + 最多 8 台机器人, 11 个客户"); c = [10, 13, 14, 22, 23, 24, 25, 30, 35, 36, 37]; v = 3700 / 60; n = len(c); t0 = TCAR[0, 1] * 60 + 1.2; home = TCAR[1, 0] * 60; F = FOOT
    G = {}                                                     # 每组 1-4 个客户: 所有顺序的 (最后服务结束时刻, 里程, 回到投放点时刻)
    for r in range(1, 5):
        for s in itertools.combinations(range(n), r):
            o = []
            for p in itertools.permutations(s):
                q, t, L = 1, t0, 0.0
                for i in p: t += F[q, c[i]] / v + 3; L += F[q, c[i]]; q = c[i]
                o.append((t, L + F[q, 1], t + F[q, 1] / v, p))
            G[s] = o
    def part(limit, key):                                      # 不超过 8 台机器人, 每台在 limit 内完成时, 总里程最短的分组
        best = {s: min((x for x in o if x[key] <= limit + 1e-9), key=lambda x: x[1], default=None) for s, o in G.items()}
        @functools.lru_cache(None)
        def f(rem, k):
            if not rem: return 0.0, ()
            if not k: return 1e18, ()
            b = (1e18, ())
            for r in range(4):
                for s in itertools.combinations(rem[1:], r):
                    g = (rem[0],) + s; x = best[g]
                    if x: y = f(tuple(j for j in rem if j not in g), k - 1); b = min(b, (x[1] + y[0], (g,) + y[1]))
            return b
        L, g = f(tuple(range(n)), 8); return L, [best[s] for s in g]
    lim = sorted({round(x[0], 6) for o in G.values() for x in o}); lo, hi = 0, len(lim) - 1
    while lo < hi:
        mid = (lo + hi) // 2
        if part(lim[mid], 0)[0] < 1e17: hi = mid
        else: lo = mid + 1
    L, g = part(lim[lo], 0); served = max(x[0] for x in g); back = max(x[2] for x in g) + home; vk = CAR[0, 1] + CAR[1, 0]
    W, o = tsp(CAR, 0, np.array(c)); p = [0] + [int(x) for x in o] + [0]; p = min(p, p[::-1], key=lambda q: (round(sum(CAR[a, b] for a, b in zip(q[:-1], q[1:])), 3), sum(TCAR[a, b] for a, b in zip(q[:-2], q[1:-1])))); W = sum(CAR[a, b] for a, b in zip(p[:-1], p[1:]))
    dr = [TCAR[a, b] * 60 for a, b in zip(p[:-1], p[1:])]; vs, vb = sum(dr[:-1]) + 33, sum(dr) + 33
    say("机器人 %d 台, 各自的客户: %s\n" % (len(g), " | ".join("-".join(str(c[i]) for i in x[3]) for x in g))); say("%-34s %10s %12s %9s | %10s %10s %9s" % ("指标", "只用货车", "货车+机器人", "变化", "论文货车", "论文两者", "论文变化"))
    for nme, a, b, pa, pb in (("时长A: 到最后一位客户服务结束 (分)", vs, served, 82, 29), ("时长B: 到货车和机器人都回仓库 (分)", vb, back, None, None), ("总能耗 Wh", W * .31, vk * .31 + L * .05, 3536.39, 2484.78), ("  货车能耗 Wh", W * .31, vk * .31, 3536.39, 1540.45), ("  机器人能耗 Wh", 0, L * .05, 0, 944.32), ("  货车里程 km", W / 1000, vk / 1000, 11.41, 4.97), ("  机器人里程 km", 0, L / 1000, 0, 18.89)):
        f = lambda x, y: "%.1f%%" % (100 * (y / x - 1)) if x else "-"
        say("%-30s %12.2f %12.2f %10s | %10s %10s %10s" % (nme, a, b, f(a, b), "未说明" if pa is None else pa, "未说明" if pb is None else pb, "-" if pa is None else f(pa, pb))); put("v2_table13", indicator=nme.strip(), van_only=a, van_robot=b, change=f(a, b), paper_van_only=pa, paper_van_robot=pb)
    say("目标: 在 8 台机器人的上限内先让最后一位客户最早服务完, 再让机器人总里程最短。第 1 版假设 11 台机器人, 超过了一辆货车的上限。")

# ---------- Table 14: 两边使用同一套流程, 唯一差别是能否拆分 ----------------------------------
BUDGET = 10000      # 合并搜索中每一边的成本计算次数, 两边相同
def reopt(m, b, Q, rule):
    """机器人减少后, 重新确定货车数、投放点和机器人分配 (论文 Step 3-4 的规则)。"""
    I = m.I; Q = Q[Q.sum(1) > 0]; k = len(Q); B = np.array([m.pos[q > 0].mean(0) for q in Q]); nv = math.ceil(k / I.van_cap); Rd = np.sqrt(((m.dpos[:, None] - B[None]) ** 2).sum(2)); sel = np.argsort(I.eta * I.Dvan[0, I.drops] + I.rho * Rd.sum(1))[:nv]
    cap_first = RULES[rule][0] == "capacity"; van = np.repeat(np.arange(nv), I.van_cap)[:k] if cap_first else m.fill(Rd[sel], nv, k)
    team = list(range(k))                                       # 共同运送同一个包裹的机器人编成一队, 必须在同一辆货车上, 否则到达时间会差几个小时
    for f in np.where((Q > 0).sum(0) > 1)[0]:
        R = np.where(Q[:, f] > 0)[0]; ids = {team[r] for r in R}; t = min(ids); team = [t if x in ids else x for x in team]
    if len(set(team)) < k:
        T = [[r for r in range(k) if team[r] == t] for t in sorted(set(team))]; T.sort(key=lambda x: -len(x)); room = np.full(nv, I.van_cap); van = np.full(k, -1)
        for x in T:
            ok = [v for v in range(nv) if room[v] >= len(x)]
            if not ok: ok = [int(room.argmax())]
            v = ok[0] if cap_first else min(ok, key=lambda v: Rd[sel[v], x].sum())
            for r in x:
                if room[v] == 0: v = int(room.argmax())
                van[r] = v; room[v] -= 1
    return m.evaluate(Q, van, sel, np.zeros(len(I.custs), int), k, nv)
def consolidate(m, b, split, budget, seed, rule, near=6):
    """合并机器人: 逐台尝试清空, 包裹从大到小移到附近机器人的空位 (split 时可以分到两台)。成本下降才接受; 一轮没有改进就换随机顺序从头再来, 直到用完预算。
    两边的起点、步骤、接受规则、随机种子和预算都相同。每当所需货车数可以减少, 就用 reopt 重新优化货车。"""
    I = m.I; rng = np.random.default_rng([14, seed]); cap = I.rob_cap; n = [0]; reop = [0]; pos = m.pos
    ev = lambda P, Q: (n.__setitem__(0, n[0] + 1), m.evaluate(Q, P["van"], P["_s"], P["lab"], P["k"], P["nv"]))[1]
    def wrap(c, s=None): c["_s"] = np.array([list(I.drops).index(int(x)) for x in c["sel"]]); return c
    def empty(P, r):
        Q = P["Q"]; c = P
        for f in sorted(np.where(Q[r] > 0)[0], key=lambda f: -Q[r, f]):
            x = Q[r, f]; ld = Q.sum(1); R = np.array([q for q in range(len(Q)) if q != r and 0 < ld[q] < cap])
            if not len(R): return None
            R = R[np.argsort([((pos[Q[q] > 0].mean(0) - pos[f]) ** 2).sum() for q in R])]; C = []
            for q in [q for q in R if cap - ld[q] >= x][:near]: Y = Q.copy(); Y[r, f] = 0; Y[q, f] += x; C.append(Y)
            if split and x > 1:
                for i, p in enumerate(R[:2 * near]):
                    for q in R[i + 1:2 * near]:
                        y = min(x - 1, cap - ld[p])
                        if x - y <= cap - ld[q]: Y = Q.copy(); Y[r, f] = 0; Y[p, f] += y; Y[q, f] += x - y; C.append(Y)
            if not C: return None
            c = min((ev(P, Y) for Y in C), key=lambda z: z["cost"]); Q = c["Q"]
        c["_s"] = P["_s"]
        if math.ceil(c["robots"] / I.van_cap) < c["vans"]:
            c = fewer_vans(c)
        return c
    def fewer_vans(c):                                          # 货车可以减少时, 重新选投放点并重新分配机器人; 更便宜才采用
        z = wrap(reopt(m, c, c["Q"], rule)); n[0] += 1; reop[0] += 1; return z if z["cost"] < c["cost"] else c
    start = wrap(dict(b))
    if math.ceil(start["robots"] / I.van_cap) < start["vans"]: start = fewer_vans(start)
    best = cur = start; first = True; idle = 0
    while n[0] < budget and idle < 50:
        a = n[0]; go = False; order = np.argsort(cur["Q"].sum(1), kind="stable") if first else rng.permutation(len(cur["Q"])); first = False
        for r in order:
            if n[0] >= budget: break
            if r >= len(cur["Q"]) or cur["Q"][r].sum() == 0: continue
            c = empty(cur, r)
            if c is not None and c["cost"] < cur["cost"] - 1e-9: cur = c; go = True
        if cur["cost"] < best["cost"] - 1e-9: best = cur
        if not go: cur = start
        idle = idle + 1 if n[0] == a else 0
    best["evals"], best["reopt"] = n[0], reop[0]; best["min_vans"] = math.ceil(best["robots"] / I.van_cap)
    best["min_vans_cost"] = reopt(m, best, best["Q"], rule)["cost"] if best["min_vans"] < best["vans"] else best["cost"]; return best      # 只用最少货车时的成本, 供核对
PAPER14 = (("cost", "综合成本", 10.53, 10.29), ("vans", "货车数", 7.55, 7.10), ("robots", "机器人数", 56.50, 54.80), ("J3_Wh", "能耗 J3 Wh", 29519.0, 29461.8), ("van_Wh", "  货车能耗 Wh", None, None), ("robot_Wh", "  机器人能耗 Wh", None, None), ("unused", "闲置容量", 18.90, 10.40), ("gap_min", "J4 间隔 分钟", None, None))
def table14(groups=range(20), budget=BUDGET, rules=RULES, quiet=False):
    if not quiet: title("Table 14  能否拆分: 20 组随机客户, 每组 100 个, 机器人容量 5。两边流程和预算完全相同")
    for rule in rules:
        T = {"no": [], "yes": []}
        for i in groups:
            I = subset(100 + i, 5); row = {}
            for arm in ("no", "yes"):
                m = solver(I, 100 + i, rule, max_modules=1 if arm == "no" else None); s = m.solve(); b = consolidate(m, s, arm == "yes", budget, 100 + i, rule); check(I, b, "14", "%s group%d split=%s" % (rule, i + 1, arm), arm == "no")
                r = dict(cost=b["cost"], vans=b["vans"], robots=b["robots"], J3_Wh=b["J"][2], van_Wh=I.eta * b["van_m"], robot_Wh=I.rho * b["rob_m"], unused=b["robots"] * 5 - int(I.nmod.sum()), gap_min=b["J"][3] * 60); T[arm].append(r); row[arm] = r
                put("v2_table14_runs", rule=rule, group=i + 1, split_allowed=arm, msgsd_cost=s["cost"], msgsd_vans=s["vans"], msgsd_robots=s["robots"], msgsd_split_parcels=int(((s["Q"] > 0).sum(0) > 1).sum()), **r, split_parcels=int(((b["Q"] > 0).sum(0) > 1).sum()), evaluations=b["evals"], van_reoptimizations=b["reopt"], phase2_added_van=bool(s["nv"] > math.ceil(s["k"] / I.van_cap)), fewest_vans_possible=b["min_vans"], cost_with_fewest_vans=b["min_vans_cost"]); row[arm + "s"] = s
            if not quiet: say("[%s] 第 %2d 组: MSGSD %.4f | 不拆分 %.4f (车 %d, 机器人 %d) | 可拆分 %.4f (车 %d, 机器人 %d)" % (rule, i + 1, row["nos"]["cost"], row["no"]["cost"], row["no"]["vans"], row["no"]["robots"], row["yes"]["cost"], row["yes"]["vans"], row["yes"]["robots"]))
        if quiet: continue
        say("\n[%s] %-20s %10s %10s %9s %30s | %9s %9s %8s" % (rule, "指标", "不拆分", "可拆分", "变化", "平均差 [95% 置信区间]", "论文不拆", "论文可拆", "论文变化"))
        for k, nme, p, q in PAPER14:
            A, B = (np.array([r[k] for r in T[a]], float) for a in ("no", "yes")); m, lo, hi = ci(B - A); c = "%.1f%%" % (100 * (B.mean() / A.mean() - 1)) if A.mean() else "-"
            say("  %-22s %12.2f %10.2f %10s %32s | %9s %9s %8s" % (nme, A.mean(), B.mean(), c, "%.3f [%.3f, %.3f]" % (m, lo, hi), p or "-", q or "-", "%.1f%%" % (100 * (q / p - 1)) if p else "-")); put("v2_table14_summary", rule=rule, indicator=nme.strip(), no_split=A.mean(), split=B.mean(), diff=m, ci_low=lo, ci_high=hi, paper_no_split=p, paper_split=q)
        d = np.array([y["cost"] - x["cost"] for x, y in zip(T["no"], T["yes"])]); say("  可拆分更便宜 %d 组, 相同 %d 组, 更贵 %d 组\n" % ((d < -1e-9).sum(), (abs(d) <= 1e-9).sum(), (d > 1e-9).sum()))

if __name__ == "__main__":
    t0 = time.perf_counter(); say("复现 v2  |  Python", platform.python_version(), "| numpy", np.__version__, "|", time.strftime("%Y-%m-%d %H:%M"))
    todo = [int(x) for x in sys.argv[1:]] or TABLES; fun = {13: table13, 8: table8, 7: table9, 9: table9, 11: table12, 12: table12, 14: table14}
    for f in [fun[x] for x in todo]: f(); save(); say("(已用 %.0f 秒)" % (time.perf_counter() - t0))
    n = len(FILES["v2_feasibility"]); say("\n可行性检查: %d 个方案中 %d 个通过, %d 个不通过。" % (n, n - BAD[0], BAD[0])); say("完成! 总用时 %.0f 秒。结果都在脚本所在的文件夹: v2_log.txt 和 v2_*.csv" % (time.perf_counter() - t0)); LOG.close()
