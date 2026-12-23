import { h, t, fill, num, table, seg, select, row, tag, legend, box } from "../ui.js";
import { groups, results, model } from "../store.js";
import { splitOrders, mean } from "../metrics.js";
import { chart, axis, tooltip, whiskers, C } from "../charts.js";
import { simulate, scenario, cost, POLICIES, RESPONSE } from "../../../core/simulator.js";
import { scenarioSeed } from "../simseed.js";
import { orderTimeline, windowOf, drawGantt } from "../gantt.js";
import { runGroups, summarize } from "../simrun.js";

const NAMES = Object.keys(POLICIES), DEF = { group: 15, a: "L2", b: "L2+G", minutes: [...RESPONSE.minutes], prob: RESPONSE.prob.map(p => p * 100), cv: 10, handover: 1, n: 50, seed: 0, k: 0 };
let S = null, RUN = null;                                     // kept when the language or page changes
export const policyName = p => p === "fixed" ? t("polFixed") : p === "arrival" ? t("polArrival") : p === "arrival+G" ? t("polArrivalG") : t(p.endsWith("+G") ? "polLeadG" : "polLead", { m: POLICIES[p].lead });

const axisName = p => p.replace("fixed", t("axFixed")).replace("arrival", t("axArrival"));

export default async root => {
  const [G, R, M] = await Promise.all([groups(), results(), model()]);
  S ||= { ...structuredClone(DEF), w4: M.alpha[3], order: null };
  const resp = () => ({ minutes: S.minutes, prob: S.prob.map(p => p / 100) }), weights = () => [M.alpha[0], M.alpha[1], M.alpha[2], S.w4];
  const simKey = () => JSON.stringify([S.minutes, S.prob, S.cv, S.handover, S.n, S.seed]);
  const assumptions = () => S.handover === DEF.handover && S.w4 === M.alpha[3] && S.minutes.every((x, i) => x === DEF.minutes[i]) && S.prob.every((x, i) => Math.abs(x - DEF.prob[i]) < 1e-9);
  const refRows = () => assumptions() ? R.extension.rows.filter(r => r.rule === "strict" && Math.abs(r.cv - S.cv / 100) < 1e-9) : [];
  let job = null, view = "chart", problems = [];

  const form = h("div", { class: "box form", style: "align-self:start" }), err = h("p", { class: "err", id: "sync-error" }), meanNote = h("p", { class: "note" });
  const gA = h("div", { id: "gantt-a" }), gB = h("div", { id: "gantt-b" }), hA = h("div"), hB = h("div"), orderBox = h("span", { style: "display:flex;gap:8px;align-items:center;font-weight:400" });
  const cards = h("section", { class: "box", id: "cards" }), chartBox = h("section", { class: "box", id: "groups20" });
  root.append(h("div", { class: "head", style: "margin-bottom:8px" }, h("h1", {}, t("syTitle")), h("p", {}, t("sySub", { s: num(M.serve, 0) }))),
    h("div", { style: "display:grid;grid-template-columns:266px minmax(0,1fr);gap:14px" }, form,
      h("div", { style: "display:flex;flex-direction:column;gap:12px;min-width:0" },
        h("section", { class: "box", id: "timeline" }, h("h2", {}, t("syTimeline"), orderBox), hA, gA, hB, gB,
          legend([["sq", "#d6ece8", t("gtWalk")], ["hatch", C.robot, t("gtRobotWait")], ["sq", C.robot, t("gtHandover")], ["osq", C.strict, t("gtResponse")], ["hatch", C.strict, t("gtCustWait")], ["dash", C.ink, t("gtGap")]])),
        h("div", { style: "display:grid;grid-template-columns:minmax(0,426px) minmax(0,1fr);gap:12px" }, cards, chartBox))));

  // ---- controls ----
  const nInput = (id, get, set, o) => h("input", { type: "number", id, min: o.min, max: o.max, step: o.step || 1, value: get(), style: o.w ? `width:${o.w}px` : "", "aria-label": o.label, onchange: e => { const v = e.target.valueAsNumber; e.target.classList.toggle("bad", !(v >= o.min && v <= o.max)); set(v); refresh(); } });
  function drawForm() {
    fill(form, h("h2", {}, t("sySettings")),
      row(t("syPolA"), select(NAMES.map(p => [p, policyName(p)]), S.a, v => { S.a = v; refresh(); }, { id: "pol-a", style: "width:184px;padding:3px 0" })), row(t("syPolB"), select(NAMES.map(p => [p, policyName(p)]), S.b, v => { S.b = v; refresh(); }, { id: "pol-b", style: "width:184px;padding:3px 0" })), h("hr"),
      h("div", { class: "lab" }, t("syResponse")),
      h("div", { style: "display:grid;grid-template-columns:auto 1fr 1fr;gap:4px 8px;align-items:center;justify-items:end" }, h("span"), h("span", { class: "note", style: "text-align:right" }, t("min")), h("span", { class: "note", style: "text-align:right" }, "%"),
        [0, 1, 2].flatMap(i => [h("span", { style: "justify-self:start" }, t("syResp" + i)), nInput("rm" + i, () => S.minutes[i], v => { S.minutes[i] = v; }, { min: 0, max: 30, step: 0.5, w: 74, label: t("syResp" + i) + " " + t("min") }), nInput("rp" + i, () => S.prob[i], v => { S.prob[i] = v; }, { min: 0, max: 100, w: 74, label: t("syResp" + i) + " %" })])),
      row(t("syHandover"), nInput("handover", () => S.handover, v => { S.handover = v; }, { min: 0, max: 15, step: 0.5 })), meanNote, h("hr"),
      row(t("syCv"), nInput("cv", () => S.cv, v => { S.cv = v; }, { min: 0, max: 100 })), row(t("syW4"), nInput("w4", () => S.w4, v => { S.w4 = v; }, { min: 0, max: 1000, step: 0.5 })),
      row(t("syN"), nInput("n", () => S.n, v => { S.n = v; }, { min: 1, max: 1000 })), row(t("sySeed"), nInput("seed", () => S.seed, v => { S.seed = v; }, { min: 0, max: 999 })), err,
      h("button", { class: "btn", id: "defaults", onclick: () => { S = { ...structuredClone(DEF), w4: M.alpha[3], order: null }; drawForm(); refresh(); } }, t("syReset")));
  }
  function check() {
    const p = []; if (![...S.minutes].every(x => x >= 0 && x <= 30)) p.push(t("eMinutes")); if (!S.prob.every(x => x >= 0) || Math.abs(S.prob.reduce((a, b) => a + b, 0) - 100) > 1e-6) p.push(t("eProb", { s: num(S.prob.reduce((a, b) => a + b, 0), 0) }));
    if (!(S.cv >= 0 && S.cv <= 100)) p.push(t("eCv")); if (!(S.handover >= 0 && S.handover <= 15)) p.push(t("eHandover")); if (!(S.w4 >= 0 && S.w4 <= 1000)) p.push(t("eW4")); if (!(Number.isInteger(S.n) && S.n >= 1 && S.n <= 1000)) p.push(t("eN")); if (!(Number.isInteger(S.seed) && S.seed >= 0 && S.seed <= 999)) p.push(t("eSeed"));
    return p;
  }
  // ---- one group: timeline of one scenario and averages over all scenarios ----
  const sc = k => { const g = G[S.group - 1]; return scenario(g.customers, S.cv / 100, scenarioSeed(g.seed, k, S.seed), resp()); };
  function timeline() {
    const g = G[S.group - 1], X = sc(S.k), orders = splitOrders(g.split), opt = { handover: S.handover, log: true }, ev = p => simulate(g.split, X, POLICIES[p], opt).events, eA = ev(S.a), eB = ev(S.b);
    const line = (e, c, p) => orderTimeline(e, c, X.X[c], p === "fixed");
    const gaps = orders.map(c => [c, line(eA, c, S.a).gap]); if (!orders.includes(S.order)) S.order = gaps.reduce((a, b) => b[1] > a[1] ? b : a)[0];
    fill(orderBox, select(G.filter(x => splitOrders(x.split).length).map(x => [x.group, t("grpOpt", { g: x.group, n: splitOrders(x.split).length })]), S.group, v => { S.group = Number(v); S.order = null; refresh(); }, { id: "sy-group", "aria-label": t("group") }),
      select(gaps.map(([c, x]) => [c, t("syOrderOpt", { c, g: num(x, 1) })]), S.order, v => { S.order = Number(v); refresh(); }, { id: "sy-order", "aria-label": t("splitOrder") }),
      h("span", {}, t("syScenario")), h("button", { class: "btn", style: "padding:2px 9px", disabled: S.k === 0, "aria-label": t("prev"), onclick: () => { S.k--; refresh(); } }, "◀"), h("b", { id: "sy-k" }, `${S.k + 1} / ${S.n}`), h("button", { class: "btn", style: "padding:2px 9px", disabled: S.k >= S.n - 1, "aria-label": t("next"), onclick: () => { S.k++; refresh(); } }, "▶"));
    const A = line(eA, S.order, S.a), B = line(eB, S.order, S.b), w = windowOf([A, B]);
    const headline = (tagText, p, o) => fill(tagText, h("b", {}, policyName(p)), h("span", { class: "note", style: "margin-left:14px" }, t(o.fixed ? "sySummaryFixed" : "sySummary", { g: num(o.gap, 2), r: num(o.wait, 2), c: num(o.customerWait, 2) })));
    headline(hA, S.a, A); headline(hB, S.b, B); drawGantt(gA, A, w, { axis: false }); drawGantt(gB, B, w);
  }
  function averages() {
    const g = G[S.group - 1], keys = ["a", "b"], acc = {}; for (const q of keys) for (const arm of ["no_split", "split"]) acc[q + arm] = [];
    for (let k = 0; k < S.n; k++) { const X = sc(k); for (const q of keys) for (const arm of ["no_split", "split"]) acc[q + arm].push(simulate(g[arm], X, POLICIES[S[q]], { handover: S.handover })); }
    const w = weights(), f = { robot: o => o.robot_wait_min_per_order, customer: o => o.customer_wait_min_per_order, gap: o => o.gap_min };
    const val = (q, arm, k) => mean(acc[q + arm].map(k === "cost" ? o => cost({ fleet: g[arm].vans + g[arm].robots, J2_h: o.J2_h, J3_Wh: g[arm].J3_Wh, J4_h: o.J4_h }, w) : f[k]));
    const cols = keys.flatMap(q => ["no_split", "split"].map(arm => [q, arm])), rows = [["robot", "mRobot", 2], ["customer", "mCustomer", 2], ["gap", "mGap", 2], ["cost", "mCost", 3]];
    fill(cards, h("h2", {}, t("syCards", { g: S.group })),
      h("table", { class: "firstline" }, h("thead", {}, h("tr", {}, h("th", { rowspan: 2 }, t("thMetric")), keys.map(q => h("th", { colspan: 2, class: "c" }, policyName(S[q])))), h("tr", {}, cols.map(([, arm]) => h("th", {}, t(arm === "split" ? "split" : "noSplit"))))),
        h("tbody", {}, rows.map(([k, name, d]) => h("tr", { class: k === "cost" ? "key" : "" }, h("td", {}, t(name)), cols.map(([q, arm]) => h("td", { "data-k": `${q}-${arm}-${k}` }, k === "customer" && S[q] === "fixed" ? "–" : num(val(q, arm, k), d))))),
          h("tr", {}, h("td", {}, t("mDiff")), keys.map(q => { const d = val(q, "split", "cost") - val(q, "no_split", "cost"); return h("td", { colspan: 2, class: "c" }, h("b", {}, num(d, 3, true)), " ", t(d < -5e-7 ? "splitBetter" : d > 5e-7 ? "splitWorse" : "splitSame")); })),
          h("tr", {}, h("td", {}, t("mEven")), keys.map(q => { const slope = mean(acc[q + "split"].map(o => o.J4_h)) - mean(acc[q + "no_split"].map(o => o.J4_h)), base = val(q, "split", "cost") - val(q, "no_split", "cost") - S.w4 * slope; return h("td", { colspan: 2, class: "c" }, slope > 1e-9 && base < 0 ? num(-base / slope, 2) : t(base < 0 ? "evenNone" : "evenNever")); })))),
      h("p", { class: "note", style: "margin-top:6px" }, t("syCardsNote", { n: S.n, seed: S.seed })));
  }
  // ---- 20 groups ----
  const bar = h("i"), prog = h("div", { class: "bar", style: "flex:1", role: "progressbar" }, bar), ptxt = h("span", { id: "run-status" }), runBtn = h("button", { class: "btn main", id: "run20", onclick: () => job ? job.cancel() : run() });
  const plot = h("div", { class: "chart", style: "height:256px" }), tab = h("div", { class: "narrow" }), what = h("p", { class: "note" });
  const viewSeg = seg([["chart", t("chart")], ["table", t("table")]], view, v => { view = v; drawRun(); });
  chartBox.append(h("h2", {}, t("sy20"), h("span", { class: "right" }, viewSeg)), h("div", { style: "display:flex;gap:10px;align-items:center;margin-bottom:4px" }, runBtn, prog, ptxt), plot, tab, what);
  const ch = chart(plot, {});
  async function run() {
    const key = simKey(), t0 = performance.now(), used = { n: S.n, seed: S.seed, cv: S.cv }; bar.style.width = "0"; runBtn.textContent = t("cancel"); ptxt.textContent = "0 / " + G.length;
    job = runGroups(G, { n: S.n, seed: S.seed, cv: S.cv / 100, response: resp(), handover: S.handover, policies: NAMES }, u => { bar.style.width = u * 100 + "%"; ptxt.textContent = `${Math.round(u * G.length)} / ${G.length}`; });
    let data = null; try { data = await job.promise; } catch (e) { err.textContent = t("eWorker") + " " + e.message; } job = null;
    if (data) RUN = { key, data, sec: (performance.now() - t0) / 1000, ...used }; if (chartBox.isConnected) drawRun();
  }
  function drawRun() {
    const fresh = RUN && RUN.key === simKey(), mine = fresh ? summarize(RUN.data, NAMES, weights()) : [], ref = Object.fromEntries(refRows().map(r => [r.policy, r]));
    runBtn.disabled = problems.length > 0 && !job; if (!job) { runBtn.textContent = t("syRun"); bar.style.width = fresh ? "100%" : "0"; ptxt.textContent = fresh ? t("syDone", { s: num(RUN.sec, 1) }) : t("syNotRun"); }
    chartBox.dataset.done = fresh ? "1" : ""; plot.hidden = view !== "chart"; tab.hidden = view !== "table";
    const has = Object.keys(ref).length, dx = plot.clientWidth < 400 ? 5 : 8, tip = ps => { const p = NAMES[ps[0].dataIndex], m = mine.find(x => x.policy === p), r = ref[p]; return `<b>${policyName(p)}</b>` + (m ? `<br>${t("syMine")}: ${num(m.diff, 3, true)} [${num(m.ci[0], 3)}, ${num(m.ci[1], 3)}]` : "") + (r ? `<br>${t("syRef")}: ${num(r.diff, 3, true)} [${num(r.ci[0], 3)}, ${num(r.ci[1], 3)}]` : ""); };
    if (view === "chart") { ch.c.resize(); ch.set({ grid: { left: 62, right: 10, top: 30, bottom: 66 }, legend: { top: 0, left: 0, itemGap: 20, itemWidth: 13, itemHeight: 12, textStyle: { fontSize: 13, color: C.ink }, data: [...(fresh ? [{ name: t("syMine"), icon: "circle" }] : []), ...(has ? [{ name: t("syRef"), icon: "diamond" }] : [])] }, tooltip: tooltip({ trigger: "axis", axisPointer: { type: "shadow", shadowStyle: { color: "rgba(20,22,31,.05)" } }, formatter: tip }),
      xAxis: axis(t("syPolicy"), { type: "category", data: NAMES.map(p => axisName(p).replace("+G", "\n+G")), nameGap: 42, axisLabel: { interval: 0, fontSize: 12, lineHeight: 14 }, axisLine: { show: true, onZero: false, lineStyle: { color: C.ink2 } } }), yAxis: axis(t("syDiffAxis"), { type: "value", nameGap: 44, axisLabel: { formatter: v => num(v, 1) } }),
      series: [{ type: "line", name: "zero", data: [], markLine: { silent: true, symbol: "none", lineStyle: { color: C.ink, type: "solid", width: 1.2 }, label: { show: false }, data: [{ yAxis: 0 }] } },
        { type: "scatter", name: t("syRef"), symbol: "diamond", symbolSize: 11, symbolOffset: [fresh ? dx : 0, 0], itemStyle: { color: "#fff", borderColor: C.ink2, borderWidth: 2 }, data: NAMES.map(p => ref[p]?.diff ?? null), z: 3 }, whiskers(t("syRef"), C.ink2, NAMES.flatMap((p, i) => ref[p] ? [[i, ...ref[p].ci]] : []), { dx: fresh ? dx : 0 }),
        { type: "scatter", name: t("syMine"), symbol: "circle", symbolSize: 10, symbolOffset: [has ? -dx : 0, 0], itemStyle: { color: C.strict }, data: mine.map(m => m.diff), z: 4 }, whiskers(t("syMine"), C.strict, mine.map((m, i) => [i, ...m.ci]), { dx: has ? -dx : 0 })] });
    } else fill(tab, table([{ h: t("syPolicy"), c: "l", f: p => h("span", { title: policyName(p) }, axisName(p)) }, { h: t("syDiffShort"), f: p => { const m = mine.find(x => x.policy === p); return m ? [h("b", {}, num(m.diff, 3, true)), h("div", { class: "ci" }, `[${num(m.ci[0], 3)}, ${num(m.ci[1], 3)}]`)] : "–"; } }, { h: t("syRefShort"), f: p => ref[p] ? [num(ref[p].diff, 3, true), h("div", { class: "ci" }, `[${num(ref[p].ci[0], 3)}, ${num(ref[p].ci[1], 3)}]`)] : "–" },
      { h: t("mRobotS"), f: p => num(mine.find(x => x.policy === p)?.robot ?? null, 2) }, { h: t("mCustomerS"), f: p => p === "fixed" ? "–" : num(mine.find(x => x.policy === p)?.customer ?? null, 2) }, { h: t("mGapS"), f: p => num(mine.find(x => x.policy === p)?.gap ?? null, 2) }, { h: t("syEven"), f: p => { const m = mine.find(x => x.policy === p); return !m ? "–" : m.even == null ? t("evenNone") : num(m.even, 2); } }], NAMES));
    fill(what, fresh ? t("syWhat", { n: RUN.n, seed: RUN.seed, cv: RUN.cv }) + " " : "", has ? t("syWhatRef") : t("syNoRef"));
  }
  function refresh() {
    problems = check(); err.textContent = problems.join(" "); const ok = !problems.length;
    meanNote.textContent = ok ? t("syMean", { m: num(S.minutes.reduce((a, x, i) => a + x * S.prob[i] / 100, 0) + S.handover, 2), s: num(M.serve, 0) }) : "";
    if (ok) { S.k = Math.min(S.k, S.n - 1); timeline(); averages(); } drawRun();
  }
  drawForm(); refresh();
  let w0 = gA.clientWidth; const watch = new ResizeObserver(() => { if (gA.clientWidth !== w0) { w0 = gA.clientWidth; if (!problems.length) timeline(); } }); watch.observe(root);
  return () => { watch.disconnect(); job?.cancel(); };
};
