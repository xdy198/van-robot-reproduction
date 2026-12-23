import { h, t, num, pct, change, table, head, box } from "../ui.js";
import { results, model, groups, plans } from "../store.js";
import { mean } from "../metrics.js";

const schematic = () => {
  const V = "#c2570c", R = "#00917c", K = "#14161f", tx = (x, y, s, a = "start", w = 400, c = K) => `<text x="${x}" y="${y}" font-size="15" text-anchor="${a}" font-weight="${w}" style="fill:${c}">${s}</text>`;
  const cust = (x, y) => `<circle cx="${x}" cy="${y}" r="6" fill="#fff" stroke="${K}" stroke-width="1.6"/>`, walk = p => `<polyline points="${p}" fill="none" stroke="${R}" stroke-width="2"/>`;
  const van = (x, y) => `<rect x="${x - 13}" y="${y - 8}" width="26" height="16" fill="${V}"/>`, bot = (x, y) => `<circle cx="${x}" cy="${y}" r="5.5" fill="${R}" stroke="#fff" stroke-width="1.2"/>`;
  const drop = (x, y, s) => `<rect x="${x - 13}" y="${y - 12}" width="26" height="24" fill="#fff" stroke="${V}" stroke-width="2.2"/>${tx(x, y + 5, s, "middle", 700)}`;
  return `<svg viewBox="0 0 640 262" style="display:block;margin:0 auto;height:224px;max-width:100%" role="img" aria-label="${t("ovFigure")}">
  <line x1="262" y1="8" x2="262" y2="222" stroke="#d5d8e0"/>
  ${tx(12, 20, t("ech1"), "start", 650)}${tx(276, 20, t("ech2"), "start", 650)}
  <path d="M58 118 L228 74 M58 134 L228 178" stroke="${V}" stroke-width="2.4" stroke-dasharray="8 5"/>
  <rect x="24" y="106" width="40" height="40" fill="${K}"/>${tx(44, 131, "0", "middle", 700, "#fff")}${tx(44, 166, t("depot"), "middle")}
  ${van(140, 97)}${van(140, 155)}${tx(140, 82, t("van") + " 1", "middle")}${tx(140, 182, t("van") + " 2", "middle")}
  ${walk("241,74 330,46 420,40 470,66 241,74")}${walk("241,74 330,104 430,112 241,74")}
  ${walk("241,178 340,150 430,112 241,178")}${walk("241,178 350,206 450,196 241,178")}
  ${drop(241, 74, "D")}${drop(241, 178, "D")}
  ${cust(330, 46)}${cust(420, 40)}${cust(470, 66)}${cust(330, 104)}${cust(340, 150)}${cust(350, 206)}${cust(450, 196)}
  <rect x="420" y="102" width="20" height="20" fill="#fff" stroke="${K}" stroke-width="2.6" transform="rotate(45 430 112)"/>${tx(430, 117, "2", "middle", 700)}
  ${bot(285, 60)}${bot(288, 90)}${bot(290, 164)}${bot(296, 192)}
  ${tx(454, 108, t("splitHere"), "start", 650)}${tx(454, 126, t("splitHere2"))}
  <g transform="translate(12 248)">${van(13, -4)}${tx(33, 0, t("van"))}${bot(100, -4)}${tx(112, 0, t("robot"))}<rect x="180" y="-13" width="18" height="17" fill="#fff" stroke="${V}" stroke-width="2"/>${tx(206, 0, t("dropoff"))}${cust(300, -4)}${tx(312, 0, t("customer"))}</g></svg>`;
};

export default async root => {
  const [R, M, G, P] = await Promise.all([results(), model(), groups(), plans()]);
  const A = R.table7_9, p = A.paper, s = A.ours.strict, n = A.ours.nearest, last = v => v.at(-1), imp = v => 100 * (last(v) / v[0] - 1);
  const T14 = Object.fromEntries(R.table14.rows.filter(r => r.key === "cost").map(r => [r.rule, r])), T13 = R.table13;
  // unit "%"/"pp" rows are compared as a difference in points, all others as a relative difference
  const rows = [
    { sec: "7·9", name: t("rCost"), p: last(p.cost), s: last(s.cost), n: last(n.cost), d: 3, key: true },
    { sec: "7·9", name: t("rEnergy"), p: last(p.J3_Wh), s: last(s.J3_Wh), n: last(n.J3_Wh), d: 0 },
    { sec: "7·9", name: t("rJ2"), p: last(p.J2_h), s: last(s.J2_h), n: last(n.J2_h), d: 1 },
    { sec: "7·9", name: t("rImprove"), p: imp(p.cost), s: imp(s.cost), n: imp(n.cost), d: 2, pts: true },
    { sec: "8", name: t("rFleet"), text: [`${p.vans} / ${p.robots}`, `${num(last(s.vans), 0)} / ${num(last(s.robots), 2)}`, `${num(last(n.vans), 0)} / ${num(last(n.robots), 2)}`], p: p.vans + p.robots, s: last(s.vans) + last(s.robots), n: last(n.vans) + last(n.robots) },
    { sec: "11", name: t("rT11"), p: R.table11.paper, s: R.table11.strict, n: R.table11.nearest, d: 2 },
    { sec: "12", name: t("rSyn"), p: R.table12.synergy.paper, s: R.table12.synergy.strict[0], n: R.table12.synergy.nearest[0], d: 2, pts: true },
    { sec: "14", name: t("rSplit"), p: change(T14.strict.paper_split, T14.strict.paper_no_split), s: change(T14.strict.split, T14.strict.no_split), n: change(T14.nearest.split, T14.nearest.no_split), d: 2, pts: true },
    { sec: "6", name: t("rGap"), p: R.table6.paper_mean_gap_pct, s: R.table6.ours_mean_gap_pct, d: 2, pts: true, one: true },
    { sec: "13", name: t("rT13"), p: T13[0].paper_van_robot, s: T13[0].van_robot, d: 1, one: true },
  ];
  const dif = (r, x) => r.pts ? num(x - r.p, 2, true) + t("pp") : pct(change(x, r.p), 1);
  const cell = (r, i) => r.text ? r.text[i] : num([r.p, r.s, r.n][i], r.d) + (r.pts ? "%" : "");
  const head2 = h("thead", {}, h("tr", {}, [["l", t("thItem")], ["c", t("thTable")], ["", t("paper")], ["", t("strict")], ["", t("vsPaper")], ["", t("nearest")], ["", t("vsPaper")]].map(([c, x]) => h("th", { class: c }, x))));
  const body = h("tbody", {}, rows.map(r => h("tr", { class: r.key ? "key" : "" }, h("td", {}, r.name), h("td", { class: "c" }, r.sec), h("td", {}, cell(r, 0)),
    r.one ? [h("td", { colspan: 3, class: "c" }, cell(r, 1) + "  " + t("oneReading")), h("td", {}, dif(r, r.s))] : [h("td", {}, cell(r, 1)), h("td", {}, dif(r, r.s)), h("td", {}, cell(r, 2)), h("td", {}, dif(r, r.n))])));

  const a = M.alpha, total = P.strict.modules.reduce((x, y) => x + y, 0), avg = mean(G.map(g => g.split.cost - g.no_split.cost));
  const params = [
    [t("pVans"), t("pVansV", { a: M.vans, b: M.vanCap })], [t("pRobots"), t("pRobotsV", { a: M.robots, b: M.robCap, c: M.capPair })],
    [t("pSpeed"), t("pSpeedV", { v: M.speed })], [t("pTimes"), t("pTimesV", { a: num(M.drop, 1), b: num(M.serve, 0) })],
    [t("pEnergy"), t("pEnergyV", { a: num(M.eta, 3), b: num(M.rho, 3) })], [t("pStart"), t("pStartV", { a: String(M.dep0).padStart(2, "0") + ":00", b: M.headway })],
    [t("pDemand"), t("pDemandV", { a: P.strict.customers.length, b: total })],
  ];
  const flow = [["f1", "#map"], ["f2", "#solve"], ["f3", "#exact"], ["f4", "#sync"]];
  const J = (x, i) => h("tr", {}, h("td", {}, h("b", {}, "J", h("sub", {}, i + 1))), h("td", { class: "l" }, t("J" + (i + 1))), h("td", {}, String(a[i])));
  root.append(head(t("ovTitle"), t("ovCite")),
    h("div", { class: "grid", style: "grid-template-columns:minmax(0,1fr) minmax(0,1.28fr)" },
      box(t("ovFigure"), h("div", { html: schematic() }), h("p", { class: "note" }, t("ovFigNote"))),
      box(t("ovModel"),
        h("p", { style: "font-size:16px;font-weight:600;margin-bottom:4px" }, "min J = ", a.map((w, i) => [i ? " + " : "", `${w}·J`, h("sub", {}, i + 1)])),
        h("div", { class: "grid", style: "grid-template-columns:minmax(0,1fr) minmax(0,1.08fr);gap:16px" },
          h("table", {}, h("thead", {}, h("tr", {}, h("th", {}), h("th", { class: "l" }, t("thTerm")), h("th", {}, t("thWeight")))), h("tbody", {}, a.map(J))),
          h("table", {}, h("tbody", {}, params.map(([k, v]) => h("tr", {}, h("td", { class: "sub", style: "white-space:nowrap" }, k), h("td", { class: "l" }, v))))))),
    ),
    h("nav", { "aria-label": t("ovFlow"), style: "display:flex;margin:10px 0;border:1px solid var(--line)" }, flow.map(([k, href], i) =>
      h("a", { href, style: `flex:1;padding:7px 14px;color:inherit;text-decoration:none;${i ? "border-left:1px solid var(--line)" : ""}` }, h("b", {}, `${i + 1}. ${t(k)}`), h("div", { class: "note" }, t(k + "d", { p: num(avg, 3) }))))),
    box(t("ovResults"), h("table", { id: "main-results", class: "tight" }, head2, body), h("p", { class: "note", style: "margin-top:6px" }, t("ovResNote"))));
};
