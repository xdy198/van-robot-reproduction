// Data access. Every number shown on a page comes from here: data/*.json, the files in core/, or the solver API.
const root = new URL("../../", import.meta.url);
// The public web version (docs/) has no solver server: it loads answers that scripts/precompute.py stored beforehand, one file per combination.
export const STATIC = document.documentElement.dataset.mode === "static";
export const offered = () => get("precomputed/index.json");
const memo = new Map();
const get = (path, kind = "json") => {
  if (!memo.has(path)) memo.set(path, fetch(new URL(path, root)).then(r => { if (!r.ok) throw new Error(`${path}: ${r.status}`); return r[kind](); }).catch(e => { memo.delete(path); throw e; }));
  return memo.get(path);
};
export const results = () => get("data/results.json");
export const nodes = () => get("data/nodes.json");
export const plans = () => get("data/rotterdam_plans.json");
export const groups = () => get("data/groups20.json");
export const vectors = () => get("tests/simulator_vectors.json");
export const osrm = () => get("core/rotterdam_osrm.json");
export const streets = () => get("static/routes_strict.json").catch(() => null);   // real street geometry, optional

// Model parameters and the paper's Table 8 are read from the program itself, so the page cannot drift away from it.
export async function model() {
  const [py, eng] = await Promise.all([get("core/rotterdam_tables_v2.py", "text"), get("core/engine.py", "text")]);
  const m = (re, s = py) => { const x = s.match(re); if (!x) throw new Error("core/ parameter not found: " + re); return x.slice(1); };
  const [vans, vanCap, robots, robCap] = m(/n_vans=(\d+), van_cap=(\d+), n_robots=(\d+), rob_cap=(\d+)/).map(Number);
  const alpha = m(/alpha=\(([^)]+)\)/)[0].split(",").map(Number);
  const [eta, rho, speed, drop, serve] = m(/eta=([\d.]+), rho=([\d.]+), v_robot=([\d.]+), t_drop=([\d.]+), t_serv=([\d.]+)/).map(Number);
  const [dep0, headway] = m(/dep0=([\d.]+), headway=([\d.]+)/).map(Number);
  const capPair = Number(m(/subset\(s, (\d+)\)/, eng)[0]);
  const t8 = m(/论文: (\d+) 辆货车, 前 \d+ 辆各 (\d+) 台机器人, 最后一辆 (\d+) 台; 各车 ([\d ]+) 个模块; 到达时间为发车后 ([\d ]+) 分钟/);
  const mods = t8[3].trim().split(/\s+/).map(Number), late = t8[4].trim().split(/\s+/).map(Number), n = Number(t8[0]);
  const table8 = mods.map((x, i) => ({ van: i + 1, robots: Number(i < n - 1 ? t8[1] : t8[2]), modules: x, arrive: late[i] }));
  return { vans, vanCap, robots, robCap, capPair, alpha, eta, rho, speed, drop, serve, dep0, headway, table8 };
}

// ---- solver API ----
export const server = { on: false, engine: "", watchers: new Set() };
export async function ping() {
  if (STATIC) return false;
  let on = false, engine = "";
  try { const r = await fetch(new URL("api/health", root), { cache: "no-store", signal: AbortSignal.timeout(4000) }); if (r.ok) { const j = await r.json(); on = j.status === "ok"; engine = j.engine; } } catch { /* offline: saved results are used */ }
  if (on !== server.on || engine !== server.engine) { Object.assign(server, { on, engine }); server.watchers.forEach(f => f()); }
  return on;
}
export async function call(path, body) {
  const r = await fetch(new URL("api/" + path, root), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`${r.status} ${(await r.text()).slice(0, 200)}`);
  return r.json();
}
export const usable = () => server.on && server.engine !== "failed";
// A solved case or pair: {result, live, elapsed_s, computed_at, from_cache}. Null when the server is off and nothing is stored for these parameters.
export async function solveCase(p) {
  if (STATIC) return { live: false, pre: true, ...await get(`precomputed/case_${p.rule}_${p.sizes}_${p.seed}.json`) };
  if (await ping() && usable()) return { live: true, ...await call("solve", p) };
  const s = (await plans())[p.rule]; return s && s.sizes === p.sizes && s.seed === p.seed ? { live: false, result: s } : null;
}
export async function solvePair(p) {
  if (STATIC) return { live: false, pre: true, ...await get(`precomputed/pair_${p.rule}_${p.group}.json`) };
  if (await ping() && usable()) return { live: true, ...await call("pair", p) };
  return p.rule === "strict" ? { live: false, result: (await groups())[p.group - 1] } : null;
}
export const memory = { solved: null, pair: null };   // handed from one page to another
