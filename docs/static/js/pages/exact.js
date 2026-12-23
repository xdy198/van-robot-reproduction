import { h, t, num, table, head, box, tag } from "../ui.js";
import { results } from "../store.js";
import { mean } from "../metrics.js";
import { chart, axis, tooltip, legendTop, legendDots, C } from "../charts.js";

export default async root => {
  const T = (await results()).table6, X = T.cases, ok = c => c.status === "optimal", bound = c => 100 * (c.msgsd_obj / c.gurobi_bound - 1), proven = X.filter(ok), open = X.filter(c => !ok(c));
  const a = h("div", { class: "chart", style: "height:296px" }), b = h("div", { class: "chart", style: "height:296px" });
  const stat = (v, k) => h("div", {}, h("b", {}, v), h("span", {}, k));
  root.append(head(t("exTitle"), t("exSub")),
    h("div", { class: "stats", style: "grid-template-columns:repeat(5,1fr);margin-bottom:12px" }, stat(num(T.paper_mean_gap_pct, 2) + "%", t("exPaperGap")), stat(num(T.ours_mean_gap_pct, 2) + "%", t("exOurGap", { n: X.length })), stat(num(mean(proven.map(c => c.msgsd_vs_gurobi_pct)), 2) + "%", t("exProvenGap", { n: proven.length })), stat(`${T.proven_optimal} / ${X.length}`, t("exProven")), stat(num(Math.max(...X.map(c => c.msgsd_sec)), 2) + " s", t("exMaxSec"))),
    h("div", { style: "display:grid;grid-template-columns:minmax(0,1.42fr) minmax(0,1fr);gap:14px" },
      box(t("exTable"), h("div", { class: "dense" }, table([
        { h: t("exParcels"), f: c => c.parcels }, { h: t("robots"), f: c => c.robots }, { h: t("exVars"), f: c => num(c.variables, 0) }, { h: t("exCons"), f: c => num(c.constraints, 0) }, { h: "Gurobi", f: c => h(ok(c) ? "b" : "span", {}, num(c.gurobi_obj, 4)) },
        { h: t("exBound"), f: c => num(c.gurobi_bound, 4) }, { h: t("exMip"), f: c => num(c.gurobi_gap_pct, 2) }, { h: t("exSecG"), f: c => num(c.gurobi_sec, 1) }, { h: t("exStatus"), c: "c", f: c => ok(c) ? t("exOptimal") : h("span", { class: "no" }, t("exLimit")) }, { h: "MSGSD", f: c => num(c.msgsd_obj, 4) }, { h: t("exSecM"), f: c => num(c.msgsd_sec, 3) }, { h: t("exDiff"), f: c => num(c.msgsd_vs_gurobi_pct, 2) }], X)), h("p", { class: "note", style: "margin-top:8px" }, t("exNote1", { n: open.length })), h("p", { class: "note" }, t("exNote2"))),
      h("div", { style: "display:flex;flex-direction:column;gap:12px;min-width:0" }, box(t("exGapT"), a), box(t("exTimeT"), b))));
  const names = X.map(c => `${c.parcels}/${c.robots}`), x = axis(t("exCase"), { type: "category", data: names, nameGap: 34, axisLabel: { interval: 0, fontSize: 12, rotate: 45 } }), grid = { left: 58, right: 12, top: 34, bottom: 54 };
  const dots = (name, cs, get, sym, st) => ({ type: "scatter", name, symbol: sym, symbolSize: 10, itemStyle: st, data: X.map(c => cs(c) ? get(c) : null) });
  chart(a, { grid, legend: legendDots({ itemGap: 14 }), tooltip: tooltip({ trigger: "axis", valueFormatter: v => v == null ? "–" : num(v, 2) + "%" }), xAxis: x, yAxis: axis(t("exGapAxis"), { type: "value", nameGap: 36, min: 0 }), series: [
    dots(t("exVsOpt"), ok, c => c.msgsd_vs_gurobi_pct, "circle", { color: C.strict }), dots(t("exVsInc"), c => !ok(c), c => c.msgsd_vs_gurobi_pct, "emptyCircle", { color: C.strict, borderWidth: 2 }), dots(t("exVsBound"), c => !ok(c), bound, "triangle", { color: C.nearest })] });
  chart(b, { grid: { ...grid, top: 34 }, legend: legendTop(), tooltip: tooltip({ trigger: "axis", valueFormatter: v => num(v, 3) + " s" }), xAxis: x, yAxis: axis(t("exTimeAxis"), { type: "log", nameGap: 44, axisLabel: { formatter: v => String(v) } }), series: [
    { type: "line", name: "Gurobi", symbol: "rect", symbolSize: 8, color: C.ink2, lineStyle: { width: 2 }, data: X.map(c => c.gurobi_sec) }, { type: "line", name: "MSGSD", symbol: "circle", symbolSize: 8, color: C.strict, lineStyle: { width: 2 }, data: X.map(c => c.msgsd_sec) }] });
};
