// Robot–customer–robot synchronization simulator. Ported from core/sync_sim.py and checked against it (tests/).
// Routes and loads are fixed; only their execution is simulated. Works in the browser (ES module) and in Node.
export const RESPONSE = { minutes: [1, 2, 7], prob: [0.5, 0.4, 0.1] }; // scenario assumption, mean 2 min
export const POLICIES = {            // lead = minutes of notice before the live ETA; gather = notify only once every robot of a split order is on its way, hand over together
  "fixed":   { mode: 2, lead: 0, gather: false }, // the paper: 3 min per stop, nobody waits
  "arrival": { mode: 0, lead: 0, gather: false }, // customer is told when the robot arrives
  "L1": { mode: 1, lead: 1, gather: false }, "L2": { mode: 1, lead: 2, gather: false }, "L3": { mode: 1, lead: 3, gather: false },
  "L5": { mode: 1, lead: 5, gather: false }, "L8": { mode: 1, lead: 8, gather: false },
  "arrival+G": { mode: 0, lead: 0, gather: true }, "L1+G": { mode: 1, lead: 1, gather: true }, "L2+G": { mode: 1, lead: 2, gather: true },
  "L3+G": { mode: 1, lead: 3, gather: true }, "L5+G": { mode: 1, lead: 5, gather: true },
};
export function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// One random scenario for a customer group: response time per customer (min) and travel-time factor per (robot, customer).
// Use the SAME scenario for both plans and for every policy (common random numbers).
export function scenario(customers, cv, seed, response = RESPONSE, robots = 60) {
  const u = rng(seed), s = Math.sqrt(Math.log(1 + cv * cv)), X = {}, Z = [];
  for (const c of customers) { let p = u(), k = 0; while (k < response.prob.length - 1 && p >= response.prob[k]) p -= response.prob[k++]; X[c] = response.minutes[k]; }
  for (let r = 0; r <= robots; r++) { Z.push({}); for (const c of customers) { const g = Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u()); Z[r][c] = Math.exp(g * s - s * s / 2); } }
  return { X, Z };
}

// plan = { vans, robots, J3_Wh, tours: [{ robot, start_min, stops: [{ customer, leg_min }], return_min }] }; sc.Z is indexed by the robot number.
// policy = a POLICIES entry or { mode, lead, gather }. log = true also returns every stop's times (for a Gantt chart).
export function simulate(plan, sc, policy, { handover = 1, log = false } = {}) {
  const { mode, lead, gather } = policy, H = mode === 2 ? 3 : handover, T = plan.tours, n = T.length, INF = Infinity;
  const C = {}, first = {}, last = {}, eta = {}, need = {}, going = {}, here = {};
  for (const t of T) for (const s of t.stops) { const c = s.customer; need[c] = (need[c] || 0) + 1; C[c] = INF; first[c] = INF; last[c] = -INF; eta[c] = -INF; going[c] = 0; here[c] = 0; }
  const pos = Array(n).fill(0), note = Array(n).fill(INF), ev = Array(n).fill(INF), kind = Array(n).fill(0), arr = Array(n).fill(0), dep = T.map(t => t.start_min), todo = Array(n).fill(true);
  let robotWait = 0, splitWait = 0, tour = 0; const events = [];
  for (;;) {
    for (let r = 0; r < n; r++) {                         // robots that have just left for their next stop
      if (!todo[r]) continue; todo[r] = false;
      const s = T[r].stops[pos[r]]; note[r] = INF;
      if (!s) { tour += dep[r] + T[r].return_min - T[r].start_min; ev[r] = INF; continue; }
      const c = s.customer, e = dep[r] + s.leg_min; ev[r] = dep[r] + s.leg_min * sc.Z[T[r].robot][c]; kind[r] = 1; going[c]++; eta[c] = Math.max(eta[c], e);
      if (mode === 1) { if (gather && need[c] > 1) { if (going[c] === need[c]) note[r] = Math.max(dep[r], eta[c] - lead); } else note[r] = Math.max(dep[r], e - lead); }
    }
    let t = INF, q = -1, what = 0;
    for (let r = 0; r < n; r++) if (note[r] < INF && note[r] <= t) { t = note[r]; q = r; what = 0; }
    for (let r = 0; r < n; r++) if (ev[r] < t) { t = ev[r]; q = r; what = 1; }
    if (q < 0) break;
    const c = T[q].stops[pos[q]].customer;
    if (what === 0) { note[q] = INF; if (C[c] === INF) C[c] = t + sc.X[c]; continue; }          // customer is notified
    const g = gather && need[c] > 1;
    if (kind[q] === 1) {                                                                          // robot arrives
      arr[q] = t; here[c]++;
      if (mode === 2) { ev[q] = t; kind[q] = 2; continue; }
      if (g && here[c] < need[c]) { ev[q] = INF; kind[q] = 3; continue; }
      if (C[c] === INF) C[c] = t + sc.X[c];
      ev[q] = Math.max(t, C[c]); kind[q] = 2; continue;
    }
    for (let r = 0; r < n; r++) if (r === q || (g && kind[r] === 3 && T[r].stops[pos[r]]?.customer === c)) {   // handover starts
      const w = t - arr[r]; robotWait += w; if (need[c] > 1) splitWait += w;
      first[c] = Math.min(first[c], t); last[c] = Math.max(last[c], t);
      if (log) events.push({ robot: T[r].robot, customer: c, left: dep[r], arrive: arr[r], handover: t, leave: t + H, customerReady: mode === 2 ? t : C[c], split: need[c] > 1 });
      dep[r] = t + H; pos[r]++; kind[r] = 0; ev[r] = INF; note[r] = INF; todo[r] = true;
    }
  }
  const ids = Object.keys(need), N = ids.length; let J2 = 0, gap = 0, cw = 0;
  for (const c of ids) { J2 += last[c]; gap += last[c] - first[c]; if (mode !== 2) cw += last[c] - C[c]; }
  return { cost: cost({ fleet: plan.vans + plan.robots, J2_h: J2 / 60, J3_Wh: plan.J3_Wh, J4_h: gap / 60 }), J2_h: J2 / 60, J4_h: gap / 60, gap_min: gap,
    robot_wait_min_per_order: robotWait / N, customer_wait_min_per_order: cw / N, split_wait_min: splitWait, tour_min: tour / n, events };
}
export const cost = (m, w = [0.1, 1e-3, 1e-4, 10]) => w[0] * m.fleet + w[1] * m.J2_h + w[2] * m.J3_Wh + w[3] * m.J4_h;
