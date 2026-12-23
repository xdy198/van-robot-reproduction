// 20-group simulation in Web Workers, and cost evaluation of its averages under any J4 weight.
import { cost } from "../../core/simulator.js";
import { ci95, mean } from "./metrics.js";

/** Returns {promise, cancel}. Result: [{group, sum: {policy: {no_split, split}}}] in group order, independent of the number of workers. */
export function runGroups(groups, opt, onProgress) {
  const n = Math.min(4, Math.max(1, (navigator.hardwareConcurrency || 2) - 1)), out = [], W = []; let next = 0, cancel;
  const promise = new Promise((ok, fail) => {
    cancel = () => { W.forEach(w => w.terminate()); ok(null); };
    const give = w => { if (next < groups.length) { const { group, seed, customers, no_split, split } = groups[next++]; w.postMessage({ group: { group, seed, customers, no_split, split }, ...opt }); } };
    for (let i = 0; i < n; i++) { const w = new Worker(new URL("./sim_worker.js", import.meta.url), { type: "module" }); W.push(w);
      w.onerror = e => { W.forEach(x => x.terminate()); fail(new Error(e.message || "worker")); };
      w.onmessage = e => { out.push(e.data); onProgress(out.length / groups.length); if (out.length === groups.length) { W.forEach(x => x.terminate()); ok(out.sort((a, b) => a.group - b.group)); } else give(w); }; give(w); }
  });
  return { promise, cancel };
}
/** Per policy: mean cost of both plans, difference with 95% CI over the groups, waits, gap, and the J4 weight at which splitting breaks even. */
export function summarize(run, policies, w) {
  return policies.map(p => {
    const c = a => run.map(g => cost(g.sum[p][a], w)), A = c("no_split"), B = c("split"), D = B.map((b, i) => b - A[i]), [diff, lo, hi] = ci95(D), m = (a, k) => mean(run.map(g => g.sum[p][a][k]));
    const slope = m("split", "J4_h") - m("no_split", "J4_h"), base = diff - w[3] * slope;
    return { policy: p, no_split: mean(A), split: mean(B), diff, ci: [lo, hi], robot: m("split", "robot"), customer: m("split", "customer"), gap: m("split", "gap"), even: slope > 1e-9 && base < 0 ? -base / slope : null };
  });
}
