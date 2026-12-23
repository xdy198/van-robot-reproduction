// Timeline of one split order under one policy: a row per robot and a row for the customer. Times come from the simulator's event log.
import { C } from "./charts.js";
import { t, num, clockSec, clock } from "./ui.js";

const NS = "http://www.w3.org/2000/svg";
const el = (tag, a, parent, text) => { const e = document.createElementNS(NS, tag); for (const k in a) e.setAttribute(k, a[k]); if (text != null) e.textContent = text; parent?.append(e); return e; };

/** Bars of one order. fixed = the paper's rule, where the customer is not modelled. */
export function orderTimeline(events, customer, response, fixed) {
  const E = events.filter(e => e.customer === customer).sort((a, b) => a.robot - b.robot), ready = E[0].customerReady;
  const first = Math.min(...E.map(e => e.handover)), last = Math.max(...E.map(e => e.handover));
  return { E, fixed, ready: fixed ? null : ready, notice: fixed ? null : ready - response, first, last, gap: last - first, wait: E.reduce((a, e) => a + e.handover - e.arrive, 0), customerWait: fixed ? null : last - ready };
}
export const windowOf = lines => { const a = Math.min(...lines.flatMap(o => [...o.E.map(e => e.arrive), o.notice ?? Infinity])), b = Math.max(...lines.flatMap(o => o.E.map(e => e.leave))); const pad = Math.max(0.8, (b - a) * 0.07); return [a - pad * 2, b + pad]; };

export function drawGantt(box, o, [x0, x1], { axis = true } = {}) {
  const W = Math.max(280, box.clientWidth), L = W < 500 ? 68 : 92, R = 14, rowH = 25, top = 6, n = o.E.length + 1, H = top + n * rowH + (axis ? 38 : 8), X = v => L + (v - x0) / (x1 - x0) * (W - L - R);
  const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, width: "100%", height: H, role: "img", "font-size": 13 }), id = "h" + Math.random().toString(36).slice(2, 7);
  const defs = el("defs", {}, svg);
  for (const [k, c] of [["r", C.robot], ["c", C.strict]]) { const p = el("pattern", { id: id + k, width: 6, height: 6, patternUnits: "userSpaceOnUse", patternTransform: "rotate(45)" }, defs); el("rect", { width: 6, height: 6, fill: "#fff" }, p); el("rect", { width: 2, height: 6, fill: c }, p); }
  const step = [0.5, 1, 2, 5, 10, 20, 30, 60].find(s => (x1 - x0) / s <= Math.min(11, (W - L - R) / 46)) || 120, yb = top + n * rowH;
  for (let v = Math.ceil(x0 / step) * step; v <= x1; v += step) { el("line", { x1: X(v), x2: X(v), y1: top, y2: yb, stroke: C.line2 }, svg); if (axis) el("text", { x: X(v), y: yb + 16, "text-anchor": "middle", "font-size": 12 }, svg, step < 1 ? clockSec(v) : clock(v)); }
  el("line", { x1: L, x2: W - R, y1: yb, y2: yb, stroke: C.ink2 }, svg); if (axis) el("text", { x: (L + W - R) / 2, y: yb + 33, "text-anchor": "middle" }, svg, t("gtAxis"));
  const bar = (a, b, y, fill, stroke, tip) => { const xa = Math.max(L, X(a)), xb = Math.min(W - R, X(b)); if (xb - xa < 0.3) return; const r = el("rect", { x: xa, y: y + 5, width: xb - xa, height: rowH - 10, fill, stroke, "stroke-width": 1.2 }, svg); el("title", {}, r, `${tip}: ${clockSec(a)} – ${clockSec(b)} (${num(b - a, 2)} ${t("min")})`); };
  o.E.forEach((e, i) => { const y = top + i * rowH; el("text", { x: 0, y: y + 17 }, svg, t("robotN", { r: e.robot }));
    bar(e.left, e.arrive, y, "#d6ece8", C.robot, t("gtWalk")); bar(e.arrive, e.handover, y, `url(#${id}r)`, C.robot, t("gtRobotWait")); bar(e.handover, e.leave, y, C.robot, C.robot, t(o.fixed ? "gtFixed" : "gtHandover")); });
  const y = top + o.E.length * rowH; el("text", { x: 0, y: y + 17, "font-weight": 650 }, svg, t("customer"));
  if (o.fixed) el("text", { x: L + 6, y: y + 17, "font-size": 13, style: `fill:${C.ink2}` }, svg, t("gtNoCustomer"));
  else {
    bar(o.notice, o.ready, y, "#fff", C.strict, t("gtResponse")); bar(o.ready, o.last, y, `url(#${id}c)`, C.strict, t("gtCustWait"));
    for (const e of o.E) bar(e.handover, e.leave, y, C.strict, C.strict, t("gtHandover"));
    const nx = X(o.notice); el("path", { d: `M${nx - 5} ${y + 1} h10 l-5 7 z`, fill: C.strict }, svg);
  }
  if (o.gap > 1e-6) for (const v of [o.first, o.last]) el("line", { x1: X(v), x2: X(v), y1: top, y2: o.fixed ? yb - rowH : yb, stroke: C.ink, "stroke-width": 1.4, "stroke-dasharray": "3 3" }, svg);
  box.replaceChildren(svg);
}
