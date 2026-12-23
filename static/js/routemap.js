// Leaflet map of one plan: depot, drop-off points, customers, van trips, robot tours, and (optionally) moving vehicles.
import { C } from "./charts.js";
import { deliveries, legs } from "./metrics.js";
import { clock } from "./ui.js";

const icon = (cls, size, html) => L.divIcon({ className: "mk " + cls, iconSize: [size, size], html });

export class RouteMap {
  /** opt: {serve, streets, onRobot, onCustomer, moving, attribution, zoomControl} */
  constructor(el, nodes, opt) {
    this.opt = opt; this.ll = nodes.map(n => [n.lat, n.lon]); this.nodes = nodes;
    this.map = L.map(el, { preferCanvas: true, zoomSnap: 0.25, zoomControl: opt.zoomControl !== false, renderer: L.canvas({ tolerance: 5, padding: 0.4 }) });
    this.map.attributionControl.setPrefix(false);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors' }).addTo(this.map);
    this.routes = L.layerGroup().addTo(this.map); this.points = L.layerGroup().addTo(this.map); this.focus = L.layerGroup().addTo(this.map); this.fleet = L.layerGroup().addTo(this.map);
    this.map.on("click", () => { if (Date.now() - (this.hit || 0) > 60) opt.onNothing?.(); });
    this.ro = new ResizeObserver(() => this.map.invalidateSize({ pan: false })); this.ro.observe(el);
  }
  dispose() { this.ro.disconnect(); this.map.remove(); }
  // Street geometry if it was fetched for this pair of points, otherwise a straight line.
  path(kind, a, b) { const g = !this.straight && this.opt.streets[kind][a + "-" + b]; return g ? g : [this.ll[a], this.ll[b]]; }
  setPlan(plan, customers) {
    this.plan = plan; this.D = deliveries(plan, this.opt.serve); this.legs = new Map(plan.tours.map(t => [t.robot, legs(t, this.opt.serve)])); this.vans = null; this.sel = {};
    this.customers = customers; const S = this.opt.streets;   // streets are drawn only when every leg of the plan has them, so one map never mixes both kinds
    this.straight = !S || plan.van_trips.some(v => !S.car["0-" + v.dropoff] || !S.car[v.dropoff + "-0"]) || plan.tours.some(t => this.legs.get(t.robot).some(g => g.kind === "walk" && !S.foot[g.from + "-" + g.to]));
    this.cum = new Map(); this.draw();
  }
  fit(pad = 14) { const used = [0, ...this.plan.van_trips.map(v => v.dropoff), ...this.customers]; this.map.fitBounds(L.latLngBounds(used.map(i => this.ll[i])), { padding: [pad, pad], animate: false }); }
  /** vans: Set of van numbers or null for all; sel: {robot} or {customer} */
  show({ vans = this.vans, sel = this.sel } = {}) { this.vans = vans; this.sel = sel || {}; this.draw(); if (this.time != null) this.at(this.time); }
  tourPath(t) { return this.legs.get(t.robot).filter(g => g.kind === "walk").flatMap((g, i) => { const p = this.path("foot", g.from, g.to); return i ? p.slice(1) : p; }); }
  draw() {
    const { plan, sel } = this, on = v => !this.vans || this.vans.has(v), click = f => e => { this.hit = Date.now(); L.DomEvent.stop(e); f(); };
    for (const g of [this.routes, this.points, this.focus, this.fleet]) g.clearLayers();
    const chosen = sel.robot ? new Set([sel.robot]) : sel.customer ? new Set((this.D.get(sel.customer) || []).map(x => x.robot)) : null;
    for (const v of plan.van_trips) if (on(v.van)) for (const [a, b] of [[0, v.dropoff], [v.dropoff, 0]]) L.polyline(this.path("car", a, b), { color: C.van, weight: 2.5, opacity: chosen ? 0.35 : 0.85, dashArray: "7 5", interactive: false }).addTo(this.routes);
    for (const t of plan.tours) if (on(t.van) && !chosen?.has(t.robot)) L.polyline(this.tourPath(t), { color: C.robot, weight: 1.5, opacity: chosen ? 0.12 : 0.45 }).on("click", click(() => this.opt.onRobot?.(t.robot))).addTo(this.routes);
    this.dots = new Map(); const served = new Set(plan.tours.filter(t => on(t.van)).flatMap(t => t.stops.map(s => s.customer)));
    const big = 22;
    for (const c of this.customers) {
      const d = this.D.get(c), vis = served.has(c); let m;
      if (d.length > 1) { m = L.marker(this.ll[c], { icon: icon("split" + (sel.customer === c ? " sel" : ""), big, `<i></i><b>${d.length}</b>`), opacity: vis ? 1 : 0.25, zIndexOffset: 500 }); }
      else m = L.circleMarker(this.ll[c], { radius: sel.customer === c ? 7 : this.opt.small ? 3.5 : 4.5, weight: sel.customer === c ? 3 : 1.5, color: sel.customer === c ? C.strict : C.ink2, fillColor: "#fff", fillOpacity: 1, opacity: vis ? 1 : 0.2 });
      m.on("click", click(() => this.opt.onCustomer?.(c))).addTo(this.points); this.dots.set(c, { m, end: d.at(-1).arrive, split: d.length > 1, done: false });
    }
    L.marker(this.ll[0], { icon: icon("depot", 20, "0"), interactive: false, zIndexOffset: 300 }).addTo(this.points);
    for (const v of plan.van_trips) if (on(v.van)) L.marker(this.ll[v.dropoff], { icon: icon("drop", 24, "D" + v.dropoff), interactive: false, zIndexOffset: 200 }).addTo(this.points);
    if (chosen) for (const t of plan.tours) if (chosen.has(t.robot)) {
      L.polyline(this.tourPath(t), { color: "#fff", weight: 7, opacity: 0.9, interactive: false }).addTo(this.focus);
      L.polyline(this.tourPath(t), { color: C.robot, weight: 3.5, opacity: 1 }).on("click", click(() => this.opt.onRobot?.(t.robot))).addTo(this.focus);
      if (sel.robot) t.stops.forEach((s, i) => { const split = this.D.get(s.customer).length > 1; L.marker(this.ll[s.customer], { icon: icon("stop", 18, i + 1), interactive: true, zIndexOffset: 700, ...(split && { icon: L.divIcon({ className: "mk stop", iconSize: [18, 18], iconAnchor: [-6, 24], html: i + 1 }) }) }).on("click", click(() => this.opt.onCustomer?.(s.customer))).addTo(this.focus); });
    }
    this.robots = new Map(); this.trucks = new Map();
    if (this.opt.moving) {
      for (const t of plan.tours) if (on(t.van)) this.robots.set(t.robot, L.circleMarker(this.ll[t.dropoff], { radius: chosen?.has(t.robot) ? 8 : 6, color: "#fff", weight: 1.5, fillColor: C.robot, fillOpacity: 1, opacity: 0 }).on("click", click(() => this.opt.onRobot?.(t.robot))));
      for (const v of plan.van_trips) if (on(v.van)) this.trucks.set(v.van, L.marker(this.ll[0], { icon: icon("van", 22, v.van), interactive: false, zIndexOffset: 900 }));
    }
  }
  along(kind, a, b, u) {                                      // point at share u of the way, by length
    const P = this.path(kind, a, b); if (P.length === 2) return [P[0][0] + (P[1][0] - P[0][0]) * u, P[0][1] + (P[1][1] - P[0][1]) * u];
    const key = kind + a + "-" + b; let S = this.cum.get(key);
    if (!S) { S = [0]; for (let i = 1; i < P.length; i++) S.push(S[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], (P[i][1] - P[i - 1][1]) * 0.617)); this.cum.set(key, S); }   // 0.617 = cos(51.9 deg)
    const x = u * S.at(-1); let i = 1; while (i < S.length - 1 && S[i] < x) i++; const w = S[i] > S[i - 1] ? (x - S[i - 1]) / (S[i] - S[i - 1]) : 0;
    return [P[i - 1][0] + (P[i][0] - P[i - 1][0]) * w, P[i - 1][1] + (P[i][1] - P[i - 1][1]) * w];
  }
  /** Move everything to time t (minutes after midnight). Counts cover the shown vans. */
  at(t) {
    this.time = t; let walking = 0, serving = 0, driving = 0, done = 0, total = 0;
    for (const [r, m] of this.robots) {
      const G = this.legs.get(r); if (t < G[0].t0 || t >= G.at(-1).t1) { if (m._map) this.fleet.removeLayer(m); continue; }
      const g = G.find(x => t < x.t1), p = g.kind === "walk" ? this.along("foot", g.from, g.to, g.t1 > g.t0 ? (t - g.t0) / (g.t1 - g.t0) : 1) : this.ll[g.from]; g.kind === "walk" ? walking++ : serving++;
      m.options.opacity = 1; m.setLatLng(p); if (!m._map) m.addTo(this.fleet);
    }
    for (const v of this.plan.van_trips) { const m = this.trucks.get(v.van); if (!m) continue;
      if (t < v.depart_min || t >= v.back_min) { if (m._map) this.fleet.removeLayer(m); continue; }
      driving++; m.setLatLng(t < v.arrive_min ? this.along("car", 0, v.dropoff, (t - v.depart_min) / (v.arrive_min - v.depart_min)) : t < v.leave_min ? this.ll[v.dropoff] : this.along("car", v.dropoff, 0, (t - v.leave_min) / (v.back_min - v.leave_min))); if (!m._map) m.addTo(this.fleet); }
    const on = this.vans && new Set(this.plan.tours.filter(x => this.vans.has(x.van)).flatMap(x => x.stops.map(s => s.customer)));
    for (const [c, d] of this.dots) { if (on && !on.has(c)) continue; total++; const x = d.end <= t; if (x) done++; if (x !== d.done) { d.done = x; if (d.split) d.m.getElement()?.classList.toggle("done", x); else d.m.setStyle({ fillColor: x ? C.ink2 : "#fff" }); } }
    return { walking, serving, driving, done, total };
  }
  span() { return [Math.min(...this.plan.van_trips.map(v => v.depart_min)), Math.max(...[...this.legs.values()].map(g => g.at(-1).t1), ...this.plan.van_trips.map(v => v.back_min))]; }
}
export { clock };
