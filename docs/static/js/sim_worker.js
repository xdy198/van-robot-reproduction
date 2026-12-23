// Runs one 100-customer group in the background with core/simulator.js. The same scenarios serve both plans and all policies.
import { simulate, scenario, POLICIES } from "../../core/simulator.js";
import { scenarioSeed } from "./simseed.js";

onmessage = ({ data: { group, n, seed, cv, response, handover, policies } }) => {
  const sum = Object.fromEntries(policies.map(p => [p, { no_split: zero(), split: zero() }]));
  for (let k = 0; k < n; k++) {
    const sc = scenario(group.customers, cv, scenarioSeed(group.seed, k, seed), response);
    for (const p of policies) for (const arm of ["no_split", "split"]) {
      const o = simulate(group[arm], sc, POLICIES[p], { handover }), a = sum[p][arm];
      a.J2_h += o.J2_h / n; a.J4_h += o.J4_h / n; a.robot += o.robot_wait_min_per_order / n; a.customer += o.customer_wait_min_per_order / n; a.gap += o.gap_min / n;
    }
  }
  for (const p of policies) for (const arm of ["no_split", "split"]) Object.assign(sum[p][arm], { fleet: group[arm].vans + group[arm].robots, J3_Wh: group[arm].J3_Wh });
  postMessage({ group: group.group, sum });
};
const zero = () => ({ J2_h: 0, J4_h: 0, robot: 0, customer: 0, gap: 0 });
