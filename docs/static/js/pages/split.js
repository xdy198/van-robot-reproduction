import { h, t, lang, fill, num, pct, change, table, seg, select, ruleSeg, head, box, tag, origin, legend } from "../ui.js";
import { results, groups, nodes, model, osrm, streets, solvePair, memory, usable, STATIC } from "../store.js";
import { splitOrders, checkPlan } from "../metrics.js";
import { RouteMap } from "../routemap.js";
import { chart, axis, tooltip, C } from "../charts.js";

const S = { rule: "strict", group: 15 };
const DEC = { cost: 3, vans: 2, robots: 2, J3_Wh: 0, van_Wh: 0, robot_Wh: 0, unused_capacity: 2, gap_min: 3 };
export default async (root, params) => {
  const [R, G, N, M, O, ST] = await Promise.all([results(), groups(), nodes(), model(), osrm(), streets()]); let busy = false;
  if (params.has("group")) S.group = Number(params.get("group"));
  const tab = h("div"), plot = h("div", { class: "chart", style: "height:318px" }), slopeNote = h("p", { class: "note" }), bar = h("div", { style: "display:flex;gap:10px;align-items:center;flex-wrap:wrap" }), err = h("p", { class: "err" }), maps = h("div", { style: "display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:8px" });
  const lab = r => r["label_" + lang()], T13 = R.table13;
  root.append(head(t("spTitle"), t("spSub", { c: M.capPair })), h("div", { style: "display:grid;grid-template-columns:minmax(0,1.72fr) minmax(0,1fr);gap:14px" },
    h("section", { class: "box" }, h("h2", {}, "Table 14", h("span", { class: "right" }, ruleSeg(S.rule, v => { S.rule = v; paint(); }))), tab, h("p", { class: "note", style: "margin-top:6px" }, t("spT14Note"))), box(t("spSlope"), plot, slopeNote)),
    h("section", { class: "box", id: "pair", style: "margin-top:14px" }, bar, err, maps, legend([["sq", C.ink, t("depot")], ["osq", C.van, t("dropoff")], ["dash", C.van, t("mpVanRoute")], ["line", C.robot, t("mpRobotRoute")], ["ring", C.ink2, t("customer")], ["dia", C.ink, t("mpSplitMark")]])),
    h("section", { class: "box", style: "margin-top:14px" }, h("h2", {}, t("spT13")), table([{ h: t("thItem"), f: lab }, { h: `${t("paper")}: ${t("spVanOnly")}`, f: r => num(r.paper_van_only, 1) }, { h: `${t("paper")}: ${t("spVanRobot")}`, f: r => num(r.paper_van_robot, 1) }, { h: t("change"), f: r => pct(change(r.paper_van_robot, r.paper_van_only), 1) }, { h: `${t("ours")}: ${t("spVanOnly")}`, f: r => num(r.van_only, 1) }, { h: `${t("ours")}: ${t("spVanRobot")}`, f: r => num(r.van_robot, 1) }, { h: t("change"), f: r => pct(change(r.van_robot, r.van_only), 1) }], T13), h("p", { class: "note", style: "margin-top:6px" }, t("spT13Note", { a: M.vanCap }))));
  const ch = chart(plot, {}); ch.c.on("click", p => { const g = Number(p.seriesId); if (g) { S.group = g; paint(); } });
  const views = {}; for (const arm of ["no_split", "split"]) { const top = h("div", { style: "display:flex;gap:12px;align-items:baseline;flex-wrap:wrap;margin-bottom:4px" }), el = h("div", { style: "height:380px;border:1px solid var(--line)" }); maps.append(h("div", { style: "min-width:0" }, top, el)); views[arm] = { top, v: new RouteMap(el, N, { serve: M.serve, streets: ST, small: true, onRobot: robot => views[arm].v.show({ sel: { robot } }), onCustomer: customer => views[arm].v.show({ sel: { customer } }), onNothing: () => views[arm].v.show({ sel: {} }) }) }; }
  function paint() {
    const list = R.table14.groups[S.rule], rows = R.table14.rows.filter(r => r.rule === S.rule), better = list.filter(g => g.split.cost < g.no_split.cost).length, equal = list.filter(g => g.split.cost === g.no_split.cost).length, cost = rows.find(r => r.key === "cost");
    fill(tab, h("table", { id: "table14", class: "nowrap" }, h("thead", {}, h("tr", {}, h("th", { rowspan: 2 }, t("thItem")), h("th", { colspan: 3, class: "c" }, t("paper")), h("th", { colspan: 4, class: "c" }, t(S.rule))), h("tr", {}, ["noSplit", "split", "change", "noSplit", "split", "change", "spDiffCi"].map(k => h("th", {}, t(k))))),
      h("tbody", {}, rows.map(r => { const d = DEC[r.key]; return h("tr", { class: r.key === "cost" ? "key" : "" }, h("td", {}, lab(r)), h("td", { class: "sub" }, num(r.paper_no_split, r.paper_no_split == null ? 0 : Math.min(d, 2))), h("td", { class: "sub" }, num(r.paper_split, Math.min(d, 2))), h("td", { class: "sub" }, r.paper_split == null ? "–" : pct(change(r.paper_split, r.paper_no_split), 1)), h("td", {}, num(r.no_split, d)), h("td", {}, num(r.split, d)), h("td", {}, r.no_split ? pct(change(r.split, r.no_split), 1) : "–"), h("td", { style: "white-space:nowrap" }, num(r.diff, d, true), " ", h("span", { class: "ci" }, `[${num(r.ci[0], d)}, ${num(r.ci[1], d)}]`))); }))));
    ch.set({ grid: { left: 58, right: 20, top: 14, bottom: 30 }, tooltip: tooltip({ trigger: "item", formatter: p => { const g = list.find(x => String(x.group) === p.seriesId); return g ? `<b>${t("grpN", { g: g.group })}</b><br>${t("noSplit")}: ${num(g.no_split.cost, 3)}<br>${t("split")}: ${num(g.split.cost, 3)}<br>${t("spSplits", { n: g.split.split_parcels })}` : `<b>${t("spPaperMean")}</b><br>${num(cost.paper_no_split, 2)} → ${num(cost.paper_split, 2)}`; } }), xAxis: axis("", { type: "category", data: [t("noSplit"), t("split")], axisLabel: { fontSize: 13 } }), yAxis: axis(t("cost"), { type: "value", scale: true, nameGap: 40, axisLabel: { formatter: v => num(v, 1) } }),
      series: [...list.map(g => { const on = g.group === S.group, same = g.split.cost === g.no_split.cost; return { id: String(g.group), type: "line", data: [g.no_split.cost, g.split.cost], symbol: "circle", symbolSize: on ? 10 : 7, z: on ? 5 : 2, triggerLineEvent: true, color: C[S.rule], itemStyle: { opacity: on ? 1 : 0.4 }, lineStyle: { width: on ? 3.5 : 1.6, opacity: on ? 1 : 0.4, type: same ? "dotted" : "solid" }, endLabel: { show: on, formatter: t("grpN", { g: g.group }), color: C.ink, fontWeight: 650, fontSize: 13 } }; }),
        { id: "paper", type: "line", data: [{ value: cost.paper_no_split, label: { show: true, position: "left", distance: 8, formatter: t("spPaperMean"), color: C.ink2, fontSize: 13 } }, cost.paper_split], symbol: "diamond", symbolSize: 12, z: 4, color: C.paper, itemStyle: { color: "#fff", borderColor: C.paper, borderWidth: 2 }, lineStyle: { width: 2.5, type: "dashed", color: C.paper } }] });
    slopeNote.textContent = t("spSlopeNote", { a: better, b: equal, c: list.length - better - equal });
    pair();
  }
  function pair(msg = "") {
    const live = memory.pair && memory.pair.result.group === S.group && memory.pair.result.rule === S.rule ? memory.pair : null, saved = STATIC ? null : S.rule === "strict" ? { live: false, result: G[S.group - 1] } : null, r = live || saved, listed = R.table14.groups[S.rule][S.group - 1];
    const pick = select(R.table14.groups[S.rule].map(g => [g.group, t("grpOpt", { g: g.group, n: g.split.split_parcels })]), S.group, v => { S.group = Number(v); paint(); }, { id: "pair-group", "aria-label": t("group") });
    const btn = h("button", { class: "btn main", id: "pair-run", disabled: busy, onclick: again }, t(busy ? "svBusy" : "spAgain")), st = h("span", { class: "note", id: "pair-status" });
    fill(bar, h("h2", { style: "margin:0" }, t("spMaps")), pick, tag(t(S.rule)), !STATIC && btn, r && origin(r), st); document.getElementById("pair").dataset.live = live ? `${S.rule}-${S.group}` : "";
    if (live) { const same = ["no_split", "split"].every(a => Math.abs(live.result[a].cost - listed[a].cost) < 0.00051); st.textContent = t(same ? "spSame" : "spNotSame"); }
    maps.style.display = r ? "grid" : "none"; err.textContent = ""; if (!r && STATIC) { if (!busy && !msg) again(); return; } if (!r) { err.className = "note"; err.textContent = t("spNeedRun", { a: num(listed.no_split.cost, 3), b: num(listed.split.cost, 3) }); return; } err.className = "err";
    for (const arm of ["no_split", "split"]) { const p = r.result[arm], c = checkPlan(p, r.result.customers, r.result.modules, M, O, M.capPair), good = c.items.every(x => x.ok), { top, v } = views[arm];
      fill(top, h("b", {}, t(arm === "split" ? "split" : "noSplit")), h("span", {}, t("spLine", { c: num(p.cost, 4), v: p.vans, r: p.robots, n: splitOrders(p).length })), h("span", { class: good ? "ok" : "no" }, t(good ? "spFeasible" : "spInfeasible"))); v.setPlan(p, r.result.customers); v.map.invalidateSize({ pan: false }); v.fit(8); }
  }
  async function again() {
    const p = { group: S.group, rule: S.rule }, t0 = performance.now(); busy = true; pair(); if (STATIC) document.getElementById("pair-status").textContent = t("loading"); const tick = setInterval(() => { const e = document.getElementById("pair-status"); if (e && !STATIC) e.textContent = t("spRunning", { s: num((performance.now() - t0) / 1000, 0) }); }, 200); let msg = "";
    try { const r = await solvePair(p); if (r?.live || r?.pre) memory.pair = r; else msg = t("spOffline"); } catch (e) { msg = t("svFail") + " " + e.message; }
    clearInterval(tick); busy = false; if (root.isConnected) { pair(msg); if (msg) { err.className = "err"; err.textContent = msg; } }
  }
  paint(); return () => { views.no_split.v.dispose(); views.split.v.dispose(); };
};
