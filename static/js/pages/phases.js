import { h, t, num, pct, change, head, box, legend } from "../ui.js";
import { results } from "../store.js";
import { chart, axis, tooltip, legendTop, legendDots, lineOf, whiskers, C } from "../charts.js";

const STEPS = ["init", "ref1", "ref2", "ref3", "ref4"], RULES = ["strict", "nearest"];
export default async root => {
  const R = await results(), A = R.table7_9, T = R.table12, rows = [...T.rows].reverse(), S = T.synergy;
  const a = h("div", { class: "chart", style: "height:214px" }), b = h("div", { class: "chart", style: "height:214px" }), f = h("div", { class: "chart", style: "height:372px" });
  const log = h("table", { id: "phase-log" }, h("thead", {}, h("tr", {}, h("th", { rowspan: 2 }, t("phStage")), RULES.map(r => h("th", { colspan: 4, class: "c" }, t(r)))), h("tr", {}, RULES.flatMap(() => ["phTried", "phFeasible", "phAccepted", "change"].map(k => h("th", {}, t(k)))))),
    h("tbody", {}, [0, 1, 2, 3].map(i => h("tr", {}, h("td", {}, t(STEPS[i + 1])), RULES.flatMap(r => { const p = A.phase_log[r][i]; return [num(p.tried, 2), num(p.feasible, 2), num(p.accepted, 2), pct(p.change_pct, 2)].map(x => h("td", {}, x)); })))));
  const total = v => change(v.at(-1), v[0]), sum = h("table", {}, h("thead", {}, h("tr", {}, [t("phTotal"), t("paper"), t("strict"), t("nearest")].map(x => h("th", {}, x)))),
    h("tbody", {}, [["cost", "cost"], ["J3_Wh", "phEnergy"], ["J2_h", "phJ2"]].map(([k, n]) => h("tr", {}, h("td", {}, t(n)), [A.paper, A.ours.strict, A.ours.nearest].map(s => h("td", {}, pct(total(s[k])))))), h("tr", {}, h("td", {}, t("phT11")), ["paper", "strict", "nearest"].map(k => h("td", {}, num(R.table11[k], 2))))));
  root.append(head(t("phTitle"), t("phSub")), h("div", { class: "grid", style: "grid-template-columns:1fr 1fr" },
    box(t("phCost"), a), box(t("phEnergyT"), b),
    h("div", { style: "display:flex;flex-direction:column;gap:14px;min-width:0" }, box(t("phLog"), log, h("p", { class: "note", style: "margin-top:6px" }, t("phLogNote"))), box(t("phTotalT"), sum)),
    box(t("phAbl"), f, h("p", { class: "note" }, t("phAblNote", { p: num(S.paper, 2), s: num(S.strict[0], 2), a: num(S.strict[1], 2), b: num(S.strict[2], 2), n: num(S.nearest[0], 2), c: num(S.nearest[1], 2), d: num(S.nearest[2], 2), v: num(T.seed_only_sd_pct.strict, 2), w: num(T.seed_only_sd_pct.nearest, 2) })))));
  const line = (el, k, name, d, gap) => chart(el, { grid: { left: gap + 18, right: 18, top: 34, bottom: 28 }, legend: legendTop(), tooltip: tooltip({ trigger: "axis", valueFormatter: v => num(v, d) }), xAxis: axis("", { type: "category", data: STEPS.map(s => t(s)), axisLabel: { interval: 0 } }), yAxis: axis(name, { type: "value", scale: true, nameGap: gap, axisLabel: { formatter: v => num(v, d > 1 ? 1 : 0) } }), series: [lineOf("paper", t("paper"), A.paper[k]), ...RULES.map(r => lineOf(r, t(r), A.ours[r][k]))] });
  line(a, "cost", t("cost"), 3, 42); line(b, "J3_Wh", t("phEnergyAxis"), 0, 56);
  const pt = (key, name, get, dy, sym) => ({ type: "scatter", name, symbol: sym, symbolSize: key === "paper" ? 11 : 9, symbolOffset: [0, dy], z: 4, itemStyle: key === "paper" ? { color: "#fff", borderColor: C.paper, borderWidth: 2 } : { color: C[key] }, data: rows.map((r, i) => [get(r), i]) });
  chart(f, { grid: { left: 78, right: 14, top: 34, bottom: 44 }, legend: legendDots({ data: [t("paper"), t("strict"), t("nearest")] }), tooltip: tooltip({ trigger: "axis", axisPointer: { type: "shadow", axis: "y", shadowStyle: { color: "rgba(20,22,31,.05)" } }, formatter: p => { const r = rows[p[0].value[1]], g = k => `${num(r[k][0], 2)}% [${num(r[k][1], 2)}, ${num(r[k][2], 2)}]`; return `<b>${t("phWithout", { p: r.without })}</b><br>${t("paper")}: ${num(r.paper, 2)}%<br>${t("strict")}: ${g("strict")}<br>${t("nearest")}: ${g("nearest")}`; } }),
    xAxis: axis(t("phAblAxis"), { type: "value", nameGap: 26, axisLabel: { formatter: v => num(v, 1) } }), yAxis: axis(t("phRemoved"), { type: "category", data: rows.map(r => r.without), nameGap: 54, splitLine: { show: true, lineStyle: { color: C.line2 } }, axisLine: { show: true, onZero: false, lineStyle: { color: C.ink2 } } }),
    series: [pt("paper", t("paper"), r => r.paper, 0, "diamond"), whiskers("w1", C.strict, rows.map((r, i) => [i, r.strict[1], r.strict[2]]), { dx: -5, horizontal: true, cap: 3 }), pt("strict", t("strict"), r => r.strict[0], -5, "circle"), whiskers("w2", C.nearest, rows.map((r, i) => [i, r.nearest[1], r.nearest[2]]), { dx: 5, horizontal: true, cap: 3 }), pt("nearest", t("nearest"), r => r.nearest[0], 5, "triangle"),
      { type: "line", data: [], markLine: { silent: true, symbol: "none", label: { show: false }, lineStyle: { color: C.ink, type: "solid", width: 1.2 }, data: [{ xAxis: 0 }] } }] });
};
