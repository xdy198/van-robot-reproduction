// Derived quantities: statistics, split orders, tour timelines, and an independent feasibility check of a plan.
export const mean = v => v.reduce((a, b) => a + b, 0) / v.length;
const T975 = { 19: 2.093024054408263 };                       // Student t quantile for 20 groups
export function ci95(v) { const n = v.length, m = mean(v), sd = Math.sqrt(v.reduce((a, x) => a + (x - m) ** 2, 0) / (n - 1)), q = T975[n - 1]; if (!q) throw new Error("t quantile missing for n=" + n); const w = q * sd / Math.sqrt(n); return [m, m - w, m + w]; }

/** customer -> [{robot, van, modules, arrive}] in order of arrival */
export function deliveries(plan, serve) {
  const D = new Map();
  for (const t of plan.tours) { let clock = t.start_min; for (const s of t.stops) { clock += s.leg_min; if (!D.has(s.customer)) D.set(s.customer, []); D.get(s.customer).push({ robot: t.robot, van: t.van, modules: s.modules, arrive: clock }); clock += serve; } }
  for (const v of D.values()) v.sort((a, b) => a.arrive - b.arrive);
  return D;
}
export const splitOrders = plan => { const n = {}; for (const t of plan.tours) for (const s of t.stops) n[s.customer] = (n[s.customer] || 0) + 1; return Object.keys(n).filter(c => n[c] > 1).map(Number).sort((a, b) => a - b); };

/** Movement of one robot: [{kind: walk|serve, from, to, t0, t1}] */
export function legs(tour, serve) {
  const L = []; let at = tour.dropoff, t = tour.start_min;
  for (const s of tour.stops) { L.push({ kind: "walk", from: at, to: s.customer, t0: t, t1: t += s.leg_min }); L.push({ kind: "serve", from: s.customer, to: s.customer, t0: t, t1: t += serve }); at = s.customer; }
  L.push({ kind: "walk", from: at, to: tour.dropoff, t0: t, t1: t += tour.return_min }); return L;
}
export const loadOf = tour => tour.stops.reduce((a, s) => a + s.modules, 0);

/** Recompute every constraint and the cost from the routes and the road-distance matrix; nothing reported by the solver is trusted. */
export function checkPlan(plan, customers, modules, M, O, robCap) {
  const need = new Map(customers.map((c, i) => [c, modules[i]])), got = new Map(), foot = O.foot.distance_m, car = O.car.distance_m, ms = M.speed * 1000 / 60;
  for (const t of plan.tours) for (const s of t.stops) got.set(s.customer, (got.get(s.customer) || 0) + s.modules);
  const loads = plan.tours.map(loadOf), perVan = {}, trips = new Map(plan.van_trips.map(v => [v.van, v])); for (const t of plan.tours) perVan[t.van] = (perVan[t.van] || 0) + 1;
  const delivered = [...need].filter(([c, q]) => got.get(c) === q).length;
  let legErr = 0, walk = 0, sync = 0;
  for (const t of plan.tours) {
    const v = trips.get(t.van); sync = Math.max(sync, v && v.dropoff === t.dropoff ? Math.abs(v.leave_min - t.start_min) : Infinity);
    let at = t.dropoff; for (const s of t.stops) { const d = foot[at][s.customer]; walk += d; legErr = Math.max(legErr, Math.abs(d / ms - s.leg_min)); at = s.customer; }
    walk += foot[at][t.dropoff]; legErr = Math.max(legErr, Math.abs(foot[at][t.dropoff] / ms - t.return_min));
  }
  const dep = Math.max(...plan.van_trips.map(v => Math.abs(v.depart_min - 60 * (M.dep0 + M.headway * (v.van - 1)))));
  const D = deliveries(plan, M.serve); let J2 = 0, J4 = 0; for (const a of D.values()) { J2 += a.at(-1).arrive / 60; J4 += (a.at(-1).arrive - a[0].arrive) / 60; }
  const J3 = M.eta * plan.van_trips.reduce((a, v) => a + car[0][v.dropoff] + car[v.dropoff][0], 0) + M.rho * walk, J1 = trips.size + plan.tours.length;
  const cost = M.alpha[0] * J1 + M.alpha[1] * J2 + M.alpha[2] * J3 + M.alpha[3] * J4, most = Math.max(...Object.values(perVan)), drops = new Set(plan.van_trips.map(v => v.dropoff)).size;
  return { cost, items: [
    { key: "ckModules", ok: delivered === need.size && got.size === need.size, got: delivered, of: need.size, d: 0 },
    { key: "ckRobotCap", ok: Math.max(...loads) <= robCap, got: Math.max(...loads), of: robCap, d: 0, max: true },
    { key: "ckVanCap", ok: most <= M.vanCap, got: most, of: M.vanCap, d: 0, max: true },
    { key: "ckVans", ok: trips.size <= M.vans, got: trips.size, of: M.vans, d: 0, max: true },
    { key: "ckRobots", ok: plan.tours.length <= M.robots, got: plan.tours.length, of: M.robots, d: 0, max: true },
    { key: "ckDrops", ok: drops === trips.size, got: drops, of: trips.size, d: 0 },
    { key: "ckSync", ok: sync < 0.002 && dep < 0.002, got: Math.max(sync, dep), err: true, d: 4 },   // the plan stores van times with 3 decimals
    { key: "ckLegs", ok: legErr < 1e-5, got: legErr, err: true, d: 6 },
    { key: "ckCost", ok: Math.abs(cost - plan.cost) < 1e-5, got: cost, of: plan.cost, d: 6 },
  ] };
}
