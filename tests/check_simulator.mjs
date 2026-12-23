// node tests/check_simulator.mjs : 1) exact match with the Python simulator, 2) the 20-group averages from the browser's own random numbers
import fs from "node:fs"; import { fileURLToPath } from "node:url"; import { simulate, scenario, POLICIES } from "../core/simulator.js";
const read = f => JSON.parse(fs.readFileSync(fileURLToPath(new URL("../" + f, import.meta.url)))), G = read("data/groups20.json"), V = read("tests/simulator_vectors.json");
let worst = 0, n = 0;
for (const v of V) for (const [p, e] of Object.entries(v.expected)) { const o = simulate(G[v.group - 1][v.plan], v, POLICIES[p]); for (const k in e) { worst = Math.max(worst, Math.abs(o[k] - e[k])); n++; } }
console.log(`exact check: ${n} values, largest difference ${worst.toExponential(2)} ->`, worst < 1e-3 ? "PASS" : "FAIL");
const S = Number(process.argv[2] || 100), t = Date.now(), ref = read("data/results.json").extension.rows;
for (const p of ["fixed", "arrival", "L2", "L2+G"]) { let a = 0, b = 0, w = 0, c = 0, g = 0;
  for (const q of G) for (let k = 0; k < S; k++) { const sc = scenario(q.customers, .1, q.seed * 1000 + k), x = simulate(q.no_split, sc, POLICIES[p]), y = simulate(q.split, sc, POLICIES[p]); a += x.cost; b += y.cost; w += y.robot_wait_min_per_order; c += y.customer_wait_min_per_order; g += y.gap_min; }
  const m = 20 * S, r = ref.find(z => z.rule === "strict" && z.cv === .1 && z.policy === p), f = z => (z / m).toFixed(3).padStart(8);
  console.log(p.padEnd(8), "JS no/split/robot/customer/gap", f(a), f(b), f(w), f(c), f(g), "| Python", r.cost_no_split, r.cost_split, r.robot_wait_min_per_order, r.customer_wait_min_per_order, r.gap_min_per_group); }
console.log(`${20 * S * 2 * 4} simulations in ${(Date.now() - t) / 1000} s`);
