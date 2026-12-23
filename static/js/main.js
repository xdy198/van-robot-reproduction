import { t, lang, setLang } from "./i18n.js";
import { h, fill, seg } from "./ui.js";
import { ping, server, STATIC } from "./store.js";
import { disposeCharts } from "./charts.js";

const PAGES = ["overview", "solve", "map", "phases", "exact", "split", "sync", "verify"];
const $ = id => document.getElementById(id);
let cleanup = null, turn = 0;

const parse = () => { const [id, q] = location.hash.slice(1).split("?"); return { id: PAGES.includes(id) ? id : "overview", params: new URLSearchParams(q || "") }; };

function chrome(id) {
  document.documentElement.lang = lang(); document.title = t("appTitle");
  fill($("brand"), t("appTitle"));
  fill($("nav"), PAGES.map((p, i) => h("a", { href: "#" + p, class: p === id ? "on" : "", "aria-current": p === id && "page" }, h("span", {}, i + 1), t("nav_" + p))));
  fill($("lang"), seg([["ko", "한국어"], ["zh", "中文"]], lang(), v => { setLang(v); show(); }));
  status(); const nav = $("nav"), on = nav.querySelector(".on"); if (on && nav.scrollWidth > nav.clientWidth) nav.scrollLeft = on.offsetLeft - (nav.clientWidth - on.offsetWidth) / 2;
}
function status() {
  $("server").className = "server" + (server.on && server.engine === "ready" ? " on" : "");
  fill($("server"), t(STATIC ? "srvStatic" : !server.on ? "srvOff" : server.engine === "ready" ? "srvOn" : server.engine === "failed" ? "srvFailed" : "srvLoading"));
}
async function show() {
  const my = ++turn, { id, params } = parse();
  cleanup?.(); cleanup = null; disposeCharts(); chrome(id);
  const root = $("page"); root.dataset.ready = ""; fill(root, h("p", { class: "note" }, t("loading"))); window.scrollTo(0, 0);
  try {
    const page = await import(`./pages/${id}.js`), view = h("div", { id: "p-" + id });
    if (my !== turn) return;
    fill(root, view); const done = await page.default(view, params);
    if (my !== turn) { done?.(); return; }
    cleanup = done || null; root.dataset.ready = id + ":" + lang();
  } catch (e) { console.error(e); if (my === turn) fill(root, h("p", { class: "err" }, t("loadError") + " " + e.message)); }
}
server.watchers.add(status);
if (!location.hash) history.replaceState(null, "", "#overview");
addEventListener("hashchange", show);
await document.fonts.load('16px "Pretendard Variable"', "가").catch(() => {});
await ping(); show();
if (!STATIC) setInterval(ping, 8000);
