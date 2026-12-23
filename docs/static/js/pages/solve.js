import { h, t, fill, num, pct, change, clock, table, select, row, ruleSeg, head, box, tag, origin } from "../ui.js";
import { results, model, plans, osrm, solveCase, memory, usable, server, STATIC, offered } from "../store.js";
import { checkPlan, loadOf } from "../metrics.js";
import { chart, axis, tooltip, legendTop, lineOf } from "../charts.js";

const S = { sizes: 1, seed: 3, rule: "strict" }, STEPS = ["init", "ref1", "ref2", "ref3", "ref4"];
let run = null;                                                // {timer, t0} while a solve is in progress

export default async root => {
  const [R, M, P, O, Q] = await Promise.all([results(), model(), plans(), osrm(), STATIC ? offered() : null]);
  const err = h("p", { class: "err" }), status = h("p", { class: "note", id: "solve-status" }), go = h("button", { class: "btn main", id: "solve-run", onclick: solve }), toMap = h("button", { class: "btn", id: "to-map", onclick: () => { location.hash = "#map?src=solved&step=ref4"; } }, t("svToMap"));
  const seed = Q ? select(Q.seeds.map(k => [k, k]), S.seed, v => { S.seed = Number(v); paint(); }, { id: "seed", style: "width:130px" }) : h("input", { type: "number", id: "seed", min: 0, max: 9999, step: 1, value: S.seed, onchange: e => { S.seed = e.target.valueAsNumber; paint(); } });
  const form = h("div", { class: "box form", style: "align-self:start" }, h("h2", {}, t("svInput")),
    row(t("svSizes"), select(Array.from({ length: 10 }, (_, i) => [i + 1, t("svSizesV", { i: i + 1 })]), S.sizes, v => { S.sizes = Number(v); paint(); }, { id: "sizes", style: "width:130px" })), row(t("svSeed"), seed),
    h("div", { class: "lab" }, t("svRule")), ruleSeg(S.rule, v => { S.rule = v; paint(); }, true), h("p", { class: "note" }, h("span", { id: "rule-note" })), go, status, err, h("hr"), toMap, h("p", { class: "note" }, t("svDemand", { n: P.strict.customers.length, q: P.strict.modules.reduce((a, b) => a + b, 0) })));
  const title = h("span"), plot = h("div", { class: "chart", style: "height:236px" }), steps = h("div", { class: "nowrap" }), load = h("div"), checks = h("div", { class: "nowrap" });
  root.append(head(t("svTitle"), t("svSub")), h("div", { style: "display:grid;grid-template-columns:266px minmax(0,1fr);gap:14px" }, form,
    h("div", { style: "display:flex;flex-direction:column;gap:12px;min-width:0" },
      h("div", { style: "display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.8fr);gap:12px" }, h("section", { class: "box" }, h("h2", {}, t("svCurve")), plot), h("section", { class: "box" }, h("h2", {}, t("svSteps"), title), steps)),
      h("div", { style: "display:grid;grid-template-columns:minmax(0,1.38fr) minmax(0,1fr);gap:12px" }, box(t("svLoad"), load), box(t("svChecks"), checks)))));
  const ch = chart(plot, {});

  async function solve() {
    const p = { ...S }; run = { t0: performance.now() }; err.textContent = ""; paint(); const tick = setInterval(() => { if (status.isConnected) status.textContent = t("svRunning", { s: num((performance.now() - run.t0) / 1000, 1) }); }, 100);
    try { const r = await solveCase(p); if (r) memory.solved = r; else err.textContent = t("svNoSaved", { sizes: P.strict.sizes, seed: P.strict.seed }); } catch (e) { err.textContent = t("svFail") + " " + e.message; }
    clearInterval(tick); run = null; if (root.isConnected) paint();
  }
  function paint() {
    const bad = !(Number.isInteger(S.seed) && S.seed >= 0 && S.seed <= 9999), r = memory.solved, X = r?.result, F = X?.steps.at(-1), same = X && X.sizes === S.sizes && X.seed === S.seed && X.rule === S.rule;
    seed.classList.toggle("bad", bad); go.disabled = !!run || bad; go.textContent = t(run ? "svBusy" : "svRun"); toMap.disabled = !X || !!run; root.dataset.solved = X && !run ? `${X.rule}-${X.sizes}-${X.seed}` : "";
    form.querySelector("#rule-note").textContent = t(S.rule === "strict" ? "ruleStrict" : "ruleNearest");
    if (bad) status.textContent = t("svSeedErr"); else if (!run) status.textContent = !X ? t(usable() || Q ? "svReady" : "svOffline") : !same ? t("svStale") : Q ? t("svPreNote", { cpu: Q.cpu, at: r.computed_at.slice(0, 10) }) : "";
    const pc = R.table7_9.paper.cost, ref = X && P[X.rule], known = X && ref.sizes === X.sizes && ref.seed === X.seed;
    fill(title, X ? [origin(r), " ", h("span", { class: "note" }, t("svShown", { sizes: X.sizes, seed: X.seed, rule: t(X.rule) }))] : tag(t("svBefore")));
    ch.set({ grid: { left: 58, right: 16, top: 34, bottom: 42 }, legend: legendTop(), tooltip: tooltip({ trigger: "axis", valueFormatter: v => num(v, 4) }), xAxis: axis(t("svStep"), { type: "category", data: [t("init"), 1, 2, 3, 4], nameGap: 26, axisLabel: { interval: 0 } }), yAxis: axis(t("cost"), { type: "value", scale: true, nameGap: 42, axisLabel: { formatter: v => num(v, 1) } }), series: [lineOf("paper", t("paper"), pc), ...(X ? [lineOf(X.rule, t(X.rule), X.steps.map(s => s.cost))] : [])] });
    const L = i => X?.phase_log[i - 1], cell = (i, f, d) => X ? num(f(X.steps[i]), d) : "–";
    fill(steps, table([{ h: t("svStep"), f: i => t(STEPS[i]) }, { h: t("paper"), f: i => num(pc[i], 4) }, { h: t("cost"), f: i => h("b", {}, cell(i, s => s.cost, 4)) }, { h: t("change"), f: i => i && X ? pct(change(X.steps[i].cost, X.steps[i - 1].cost)) : "–" }, { h: t("svFleet"), f: i => X ? `${X.steps[i].vans} / ${X.steps[i].robots}` : "–" }, { h: "J3 (Wh)", f: i => cell(i, s => s.J3_Wh, 0) }, { h: t("svCand"), f: i => i && X ? `${L(i).tried} / ${L(i).feasible} / ${L(i).accepted}` : "–" }], [0, 1, 2, 3, 4]),
      h("p", { class: "note", style: "margin-top:6px" }, !X ? t("svPaperFirst") : !r.live && !r.pre ? t("svSavedNote") : known ? (X.steps.every((s, i) => s.cost === ref.steps[i].cost) ? t("svMatch") : t("svNoMatch")) : t("svPaperNote")));
    const vans = Array.from({ length: Math.max(M.table8.length, F?.van_trips.length || 0) }, (_, i) => ({ p: M.table8[i], v: F?.van_trips[i], n: i + 1 })), sum = (a, k) => a.reduce((x, y) => x + y[k], 0);
    const loads = v => F.tours.filter(x => x.van === v.van).map(x => `${x.robot}(${loadOf(x)})`).join(" ");
    fill(load, h("div", { class: "scroll" }, h("table", { id: "load-table" }, h("thead", {}, h("tr", {}, h("th", { rowspan: 2 }, t("van")), h("th", { colspan: 3, class: "c" }, t("paper") + " Table 8"), h("th", { colspan: 5, class: "c" }, X ? t(X.rule) : t("svBefore"))), h("tr", {}, [t("svAfter"), t("robots"), t("modules"), t("mpDrop"), t("mpArrive"), t("svAfter"), t("robots"), t("modules")].map(x => h("th", {}, x)))),
      h("tbody", {}, vans.map(({ p, v, n }) => h("tr", { title: v ? loads(v) : null }, h("td", {}, n), [p?.arrive, p?.robots, p?.modules].map(x => h("td", { class: "sub" }, x ?? "–")), v ? ["D" + v.dropoff, clock(v.arrive_min), num(v.arrive_min - v.depart_min, 1), v.robots, h("b", {}, v.modules)].map(x => h("td", {}, x)) : ["–", "–", "–", "–", "–"].map(x => h("td", {}, x)))),
        h("tr", { class: "key" }, h("td", {}, t("svTotal")), h("td"), h("td", { class: "sub" }, sum(M.table8, "robots")), h("td", { class: "sub" }, sum(M.table8, "modules")), h("td"), h("td"), h("td"), h("td", {}, F ? sum(F.van_trips, "robots") : "–"), h("td", {}, F ? sum(F.van_trips, "modules") : "–"))))), h("p", { class: "note", style: "margin-top:6px" }, t("svLoadNote")));
    if (F) { const c = checkPlan(F, X.customers, X.modules, M, O, M.robCap); fill(checks, checkTable(c.items)); } else fill(checks, h("p", { class: "note" }, t("svChecksWait")));
  }
  const w = () => paint(); server.watchers.add(w); paint(); return () => server.watchers.delete(w);
};
export const checkTable = items => table([{ h: t("ckItem"), c: "l", f: c => t(c.key) }, { h: t("ckValue"), f: c => c.err ? t("ckErr", { e: c.got < 1e-9 ? "0" : c.got.toExponential(1) }) : c.d ? num(c.got, c.d) : `${c.got} ${c.max ? "≤" : "/"} ${c.of}` }, { h: t("ckResult"), c: "c", f: c => h("span", { class: c.ok ? "ok" : "no" }, t(c.ok ? "pass" : "fail")) }], items);
