import { h, t, fill, num, clock, clockSec, table, seg, select, ruleSeg, row, box, origin, legend } from "../ui.js";
import { nodes, plans, groups, model, streets, memory } from "../store.js";
import { splitOrders, loadOf } from "../metrics.js";
import { RouteMap } from "../routemap.js";
import { C } from "../charts.js";

const STEPS = ["init", "ref1", "ref2", "ref3", "ref4"], S = { src: "case", rule: "strict", step: "ref4", group: 15, arm: "split", speed: 5, time: null, sel: {}, vans: null };

export default async (root, params) => {
  const [N, P, G, M, ST] = await Promise.all([nodes(), plans(), groups(), model(), streets()]);
  if (params.has("src")) Object.assign(S, { src: params.get("src"), rule: params.get("rule") || S.rule, step: params.get("step") || S.step, group: Number(params.get("group") || S.group), arm: params.get("arm") || S.arm, time: params.has("t") ? Number(params.get("t")) : null, sel: params.has("robot") ? { robot: Number(params.get("robot")) } : params.has("customer") ? { customer: Number(params.get("customer")) } : {}, vans: null });
  if (S.src === "solved" && !memory.solved) S.src = "case";
  if (S.src === "pair" && !memory.pair) S.src = "group";
  let playing = false, raf = 0, prev = 0, span = [0, 1], plan;

  const mapEl = h("div", { id: "map", style: "flex:1;min-height:0" }), slider = h("input", { type: "range", id: "time", step: "any", "aria-label": t("mpTime"), style: "flex:1;min-width:0", oninput: e => { stop(); setTime(Number(e.target.value)); } });
  const now = h("b", { id: "clock", style: "font-size:20px;min-width:86px" }), play = h("button", { class: "btn main", id: "play", style: "min-width:84px", onclick: () => playing ? stop() : start() });
  const side = h("div", { style: "display:flex;flex-direction:column;gap:10px;min-height:0;overflow:auto" }), filters = h("div", { style: "display:flex;gap:8px 14px;align-items:center;flex-wrap:wrap;margin-bottom:8px;min-height:32px" });
  const stats = h("div", { class: "stats", id: "stats" }), detail = h("div", { class: "box", id: "detail" }), vanBox = h("div", { class: "box" }), drawn = h("p", { class: "note" });
  root.append(h("div", { style: "display:flex;flex-direction:column;height:calc(100vh - 96px);min-height:640px" },
    h("div", { class: "head", style: "margin-bottom:6px" }, h("h1", {}, t("mpTitle"))), filters,
    h("div", { style: "flex:1;min-height:0;display:grid;grid-template-columns:minmax(0,1fr) 352px;gap:14px" },
      h("div", { style: "display:flex;flex-direction:column;min-height:0;border:1px solid var(--line)" }, mapEl,
        h("div", { class: "playbar", style: "display:flex;align-items:center;gap:12px;padding:8px 12px;border-top:1px solid var(--line)" }, play, now, slider,
          h("label", { style: "white-space:nowrap" }, t("mpSpeed"), " ", select([1, 2, 5, 10, 20].map(x => [x, t("mpSpeedV", { x })]), S.speed, v => { S.speed = Number(v); }, { id: "speed" }))),
        h("div", { style: "padding:0 12px 8px" }, legend([["sq", C.van, t("van")], ["dash", C.van, t("mpVanRoute")], ["dot", C.robot, t("robot")], ["line", C.robot, t("mpRobotRoute")], ["ring", C.ink2, t("mpWaiting")], ["dot", C.ink2, t("mpServed")], ["dia", C.ink, t("mpSplitMark")]]), drawn)),
      side)));
  side.append(stats, detail, vanBox);
  const view = new RouteMap(mapEl, N, { serve: M.serve, streets: ST, moving: true, onRobot: r => pick({ robot: r }), onCustomer: c => pick({ customer: c }), onNothing: () => pick({}) });

  function current() {
    if (S.src === "group" || S.src === "pair") { const r = S.src === "pair" ? memory.pair : { live: false, result: G[S.group - 1] }; return { origin: r, plan: r.result[S.arm], customers: r.result.customers }; }
    const r = S.src === "solved" ? memory.solved : { live: false, result: P[S.rule] }; return { origin: r, plan: r.result.steps.find(s => s.step === S.step), customers: r.result.customers };
  }
  function drawFilters() {
    const cur = current(), re = () => { S.sel = {}; S.vans = null; load(); };
    const src = [["case", t("mpSrcCase", { n: P.strict.customers.length })], ["group", t("mpSrcGroup", { n: G[0].customers.length })]];
    if (memory.solved) src.push(["solved", t("mpSrcSolved", { sizes: memory.solved.result.sizes, seed: memory.solved.result.seed, rule: t(memory.solved.result.rule) })]);
    if (memory.pair) src.push(["pair", t("mpSrcPair", { group: memory.pair.result.group, rule: t(memory.pair.result.rule || "strict") })]);
    fill(filters, select(src, S.src, v => { S.src = v; S.time = null; re(); }, { id: "src", "aria-label": t("mpSource") }),
      S.src === "case" && ruleSeg(S.rule, v => { S.rule = v; re(); }),
      (S.src === "case" || S.src === "solved") && seg(STEPS.map(s => [s, t(s)]), S.step, v => { S.step = v; re(); }),
      S.src === "group" && select(G.map(g => [g.group, t("grpOpt", { g: g.group, n: splitOrders(g.split).length })]), S.group, v => { S.group = Number(v); re(); }, { id: "group", "aria-label": t("group") }),
      (S.src === "group" || S.src === "pair") && seg([["no_split", t("noSplit")], ["split", t("split")]], S.arm, v => { S.arm = v; re(); }),
      origin(cur.origin), h("span", { class: "right" }, t("cost") + " ", h("b", { id: "plan-cost" }, num(cur.plan.cost, 4))));
  }
  function load() {
    const cur = current(); plan = cur.plan; drawFilters();
    view.setPlan(plan, cur.customers); view.fit(); view.show({ vans: S.vans, sel: S.sel });
    span = view.span(); slider.min = span[0]; slider.max = span[1]; if (S.time == null || S.time > span[1]) S.time = span[0];
    fill(drawn, t(view.straight ? "mpStraight" : "mpStreet")); setTime(S.time); drawDetail(); drawVans();
  }
  function setTime(x) {
    S.time = Math.min(span[1], Math.max(span[0], x)); slider.value = S.time; const c = view.at(S.time); now.textContent = clockSec(S.time);
    const cell = (v, k, id) => h("div", {}, h("b", { id }, v), h("span", {}, t(k)));
    fill(stats, cell(`${c.done} / ${c.total}`, "mpDone", "s-done"), cell(c.walking + c.serving, "mpOut", "s-out"), cell(c.driving, "mpVansOut", "s-vans"));
  }
  function frame(ts) { if (!playing) return; const dt = Math.min(0.1, (ts - prev) / 1000); prev = ts; if (S.time >= span[1]) return stop(); setTime(S.time + dt * S.speed); raf = requestAnimationFrame(frame); }
  function start() { if (S.time >= span[1]) setTime(span[0]); playing = true; prev = performance.now(); raf = requestAnimationFrame(frame); play.textContent = t("pause"); }
  function stop() { playing = false; cancelAnimationFrame(raf); play.textContent = t("play"); }
  function pick(sel) { S.sel = sel; view.show({ sel }); drawDetail(); }

  function drawDetail() {
    const robots = plan.tours.map(x => [x.robot, t("mpRobotOpt", { r: x.robot, v: x.van })]), splits = splitOrders(plan);
    const chooser = h("div", { style: "display:flex;gap:8px;margin-bottom:8px" },
      select([["", t("mpPickRobot")], ...robots], S.sel.robot || "", v => pick(v ? { robot: Number(v) } : {}), { id: "pick-robot", style: "flex:1;min-width:0", "aria-label": t("mpPickRobot") }),
      select([["", splits.length ? t("mpPickSplit", { n: splits.length }) : t("mpNoSplit")], ...splits.map(c => [c, t("custN", { c })])], splits.includes(S.sel.customer) ? S.sel.customer : "", v => pick(v ? { customer: Number(v) } : {}), { id: "pick-split", disabled: !splits.length, style: "flex:1;min-width:0", "aria-label": t("splitOrder") }));
    if (S.sel.robot) {
      const x = plan.tours.find(q => q.robot === S.sel.robot); if (!x) { S.sel = {}; return drawDetail(); }
      const G = view.legs.get(x.robot), arrive = G.filter(g => g.kind === "serve");
      fill(detail, chooser, h("h2", {}, t("mpRobotHead", { r: x.robot })), h("p", { class: "note", style: "margin-bottom:4px" }, t("mpRobotSub", { v: x.van, d: x.dropoff, a: clock(x.start_min), b: clock(G.at(-1).t1), m: num(x.metres / 1000, 2), q: loadOf(x) })),
        table([{ h: "#", f: s => s.i }, { h: t("customer"), c: "l", f: s => [String(s.customer), view.D.get(s.customer).length > 1 && h("span", { class: "tag warn", style: "margin-left:6px" }, t("splitTag"))] }, { h: t("modules"), f: s => s.modules }, { h: t("mpArrive"), f: s => clock(s.at) }],
          x.stops.map((s, i) => ({ ...s, i: i + 1, at: arrive[i].t0 })), { rowClass: () => "pick", onRow: s => pick({ customer: s.customer }) }));
    } else if (S.sel.customer) {
      const d = view.D.get(S.sel.customer); if (!d) { S.sel = {}; return drawDetail(); }
      const gap = d.at(-1).arrive - d[0].arrive;
      fill(detail, chooser, h("h2", {}, t("custN", { c: S.sel.customer }), d.length > 1 && h("span", { class: "tag warn" }, t("mpSplitInto", { n: d.length }))),
        table([{ h: t("robot"), c: "l", f: r => r.robot }, { h: t("van"), f: r => r.van }, { h: t("modules"), f: r => r.modules }, { h: t("mpArrive"), f: r => d.length > 1 ? clockSec(r.arrive) : clock(r.arrive) }], d, { rowClass: () => "pick", onRow: r => pick({ robot: r.robot }) }),
        h("p", { class: "note", style: "margin-top:6px" }, d.length > 1 ? t("mpGap", { g: num(gap, 2), n: d.length, q: d.reduce((a, r) => a + r.modules, 0) }) : t("mpWhole")));
    } else fill(detail, chooser, h("p", { class: "note" }, t("mpHint")));
  }
  function drawVans() {
    const all = plan.van_trips.map(v => v.van), on = v => !S.vans || S.vans.has(v), apply = () => { view.show({ vans: S.vans }); drawVans(); setTime(S.time); };
    const toggle = v => { const s = new Set(S.vans || all); s.has(v) ? s.delete(v) : s.add(v); S.vans = s.size === all.length ? null : s; apply(); };
    fill(vanBox, h("h2", {}, t("mpVans"), h("button", { class: "btn right", style: "padding:1px 9px", onclick: () => { S.vans = null; apply(); } }, t("mpAll"))),
      table([{ h: t("van"), c: "l", f: v => h("label", { style: "white-space:nowrap" }, h("input", { type: "checkbox", checked: on(v.van), onchange: () => toggle(v.van) }), " " + v.van) }, { h: t("mpDrop"), c: "c", f: v => "D" + v.dropoff }, { h: t("mpDepart"), f: v => clock(v.depart_min) }, { h: t("mpArrive"), f: v => clock(v.arrive_min) }, { h: t("robots"), f: v => v.robots }, { h: t("modules"), f: v => v.modules }], plan.van_trips));
  }
  stop(); load();
  return () => { stop(); view.dispose(); };
};
