import { h, t, fill, num, table, head, box, tag, origin } from "../ui.js";
import { results, plans, groups, vectors, model, osrm, call, ping, usable, solveCase, solvePair, STATIC } from "../store.js";
import { checkPlan } from "../metrics.js";
import { simulate, POLICIES } from "../../../core/simulator.js";
import { policyName } from "./sync.js";

const TOL = 1e-6, STEPS = ["init", "ref1", "ref2", "ref3", "ref4"];
const verdict = ok => h("span", { class: ok ? "ok" : "no" }, t(ok ? "pass" : "fail"));
export default async root => {
  const [R, P, G, V, M, O] = await Promise.all([results(), plans(), groups(), vectors(), model(), osrm()]);
  const go = h("button", { class: "btn main", id: "verify-run", onclick: run }, t("vfRun")), overall = h("b", { id: "verify-status" }, t("vfNot"));
  const a = h("div", { class: "tight" }), b = h("div"), c = h("div"), sumA = h("p", { style: "margin-bottom:6px" }), total = V.reduce((n, v) => n + Object.values(v.expected).reduce((m, e) => m + Object.keys(e).length, 0), 0);
  const F = R.feasibility, all = F.reduce((n, f) => n + f.plans, 0), good = F.reduce((n, f) => n + f.passed, 0);
  root.append(head(t("vfTitle"), t("vfSub")), h("div", { style: "display:flex;gap:14px;align-items:center;margin-bottom:12px" }, go, overall),
    h("div", { style: "display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:14px" },
      box(t("vfSim", { n: total }), sumA, a),
      box(t("vfAns"), b)),
    h("section", { class: "box", style: "margin-top:14px" }, h("h2", {}, t("vfFeas")), h("div", { class: "tight", style: "display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:14px 34px" },
        table([{ h: t("vfSource"), c: "l", f: r => r.name }, { h: t("vfPlans"), f: r => r.plans }, { h: t("vfPassed"), f: r => r.passed }, { h: t("vfHow"), c: "l", f: r => tag(t("saved"), "saved") }], [...F.map(f => ({ ...f, name: "Table " + f.table })), { name: t("svTotal"), plans: all, passed: good }], { rowClass: r => r.name === t("svTotal") ? "key" : "" }), c)),
    box(t("vfLimits"), h("table", {}, h("thead", {}, h("tr", {}, h("th", {}, t("vfTopic")), h("th", { class: "l" }, t("vfDetail")))), h("tbody", {}, ["coord", "dist", "sizes", "reading", "genoa", "speed", "response", "fixedRoute"].map(k => h("tr", {}, h("td", { style: "white-space:nowrap;font-weight:600;vertical-align:top" }, t("as_" + k)), h("td", { class: "l" }, t("as_" + k + "_d", { q: P.strict.modules.reduce((x, y) => x + y, 0), v: M.speed })))))))); root.lastChild.style.marginTop = "14px"; root.lastChild.id = "limits";
  const answers = [["strict", { sizes: P.strict.sizes, seed: P.strict.seed, rule: "strict" }], ["nearest", { sizes: P.nearest.sizes, seed: P.nearest.seed, rule: "nearest" }]], pairG = 4;   // the group named in the assignment's reference answers
  const lines = () => [...answers.flatMap(([r]) => STEPS.map((s, i) => ({ id: r + s, name: `${t(r)}, ${t(s)}`, want: P[r].steps[i].cost }))), { id: "p0", name: `${t("grpN", { g: pairG })}, ${t("noSplit")}`, want: G[pairG - 1].no_split.cost }, { id: "p1", name: `${t("grpN", { g: pairG })}, ${t("split")}`, want: G[pairG - 1].split.cost }];
  let got = {}, state = "";
  const drawB = () => { const L = lines(), tb = rows => table([{ h: t("vfCase"), c: "l", f: r => r.name }, { h: t("vfRef"), f: r => num(r.want, 6) }, { h: t("vfGot"), f: r => r.id in got ? num(got[r.id], 6) : "–" }, { h: t("ckResult"), c: "c", f: r => r.id in got ? verdict(got[r.id] === r.want) : "–" }], rows); fill(b, h("div", { class: "tight" }, tb(L)), h("p", { class: "note", style: "margin-top:6px" }, state || t("vfAnsNote"))); };
  const drawA = r => { fill(a, table([{ h: t("syPolicy"), c: "l", f: p => policyName(p) }, { h: t("vfItems"), f: p => r ? r[p].n : "–" }, { h: t("vfPassed"), f: p => r ? r[p].ok : "–" }, { h: t("vfMax"), f: p => r ? r[p].worst === 0 ? "0" : r[p].worst.toExponential(2) : "–" }, { h: t("ckResult"), c: "c", f: p => r ? verdict(r[p].ok === r[p].n) : "–" }], Object.keys(V[0].expected))); };
  drawA(); drawB(); sumA.textContent = t("vfSimNote", { n: total, e: TOL.toExponential(0) }); fill(c, h("p", { class: "note" }, t("vfPlanNote")));
  async function run() {
    go.disabled = true; got = {}; state = ""; overall.className = ""; overall.textContent = t("vfRunning"); root.dataset.verified = ""; await new Promise(r => setTimeout(r, 30));
    const r = {}; for (const v of V) for (const [p, e] of Object.entries(v.expected)) { const o = simulate(G[v.group - 1][v.plan], v, POLICIES[p]), s = r[p] ||= { n: 0, ok: 0, worst: 0 }; for (const k in e) { const d = Math.abs(o[k] - e[k]); s.n++; s.worst = Math.max(s.worst, d); if (d < TOL) s.ok++; } }
    const n = Object.values(r).reduce((x, s) => x + s.n, 0), ok = Object.values(r).reduce((x, s) => x + s.ok, 0), worst = Math.max(...Object.values(r).map(s => s.worst)); drawA(r);
    fill(sumA, h("b", { id: "sim-summary", class: ok === n ? "ok" : "no" }, t("vfSimDone", { ok, n, w: worst.toExponential(2) })));
    const list = [...["strict", "nearest"].flatMap(x => P[x].steps.map(s => [s, P[x].customers, P[x].modules, M.robCap])), ...G.flatMap(g => [g.no_split, g.split].map(s => [s, g.customers, g.modules, M.capPair]))], pass = list.filter(x => checkPlan(x[0], x[1], x[2], M, O, x[3]).items.every(i => i.ok)).length;
    fill(c, h("p", { id: "plan-check" }, tag(t("syMine"), "live"), " ", h("b", { class: pass === list.length ? "ok" : "no" }, t("vfPlanDone", { ok: pass, n: list.length }))), h("p", { class: "note" }, t("vfPlanNote")));
    const ask = STATIC ? (path, p) => path === "solve" ? solveCase(p) : solvePair(p) : call; let live = STATIC || await ping() && usable(), fine = ok === n && pass === list.length, times = [];
    if (live) try {
      state = t("vfSolving"); drawB();
      for (const [rule, p] of answers) { const x = await ask("solve", p); x.result.steps.forEach(s => { got[rule + s.step] = s.cost; }); times.push(x); drawB(); }
      const x = await ask("pair", { group: pairG, rule: "strict" }); got.p0 = x.result.no_split.cost; got.p1 = x.result.split.cost; times.push(x);
      state = t("vfAnsDone", { s: num(times.reduce((q, y) => q + y.elapsed_s, 0), 1), c: times.filter(y => y.from_cache).length, n: times.length }); fine &&= lines().every(l => got[l.id] === l.want);
    } catch (e) { live = false; state = t("svFail") + " " + e.message; } else state = t("vfOffline");
    if (!root.isConnected) return; drawB(); go.disabled = false; overall.className = fine ? live ? "ok" : "" : "no"; overall.textContent = t(!fine ? "vfBad" : live ? "vfGood" : "vfPart"); root.dataset.verified = fine && live ? "1" : "0";
  }
};
