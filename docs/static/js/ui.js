// Small DOM and formatting helpers shared by all pages.
import { t, lang } from "./i18n.js";

export function h(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (k === "class") e.className = v;
    else if (k === "style") e.style.cssText = v;
    else if (k === "html") e.innerHTML = v;
    else if (k in e && k !== "list" && typeof v !== "string") e[k] = v;
    else e.setAttribute(k, v === true ? "" : v);
  }
  e.append(...kids.flat(9).filter(x => x != null && x !== false).map(x => x instanceof Node ? x : document.createTextNode(String(x))));
  return e;
}
export const fill = (el, ...kids) => { el.replaceChildren(...kids.flat(9).filter(x => x != null && x !== false).map(x => x instanceof Node ? x : document.createTextNode(String(x)))); return el; };

// Numbers: fixed decimals (half away from zero, free of binary artefacts such as 11.5795 -> 11.579), thousands separators, a true minus sign, and a dash for "not reported".
export function num(x, d = 2, sign = false) {
  if (x == null || Number.isNaN(x)) return "–";
  const k = 10 ** d; let s = (Math.round(Number((Math.abs(x) * k).toPrecision(12))) / k).toFixed(d); const neg = x < 0 && Number(s) !== 0;
  let [a, b] = s.split("."); a = a.replace(/\B(?=(\d{3})+$)/g, ",");
  return (neg ? "−" : sign && Number(s) !== 0 ? "+" : "") + (b ? a + "." + b : a);
}
export const pct = (x, d = 2) => x == null || !Number.isFinite(x) ? "–" : num(x, d, true) + "%";
export const change = (ours, paper) => paper ? 100 * (ours / paper - 1) : null;
export const clock = m => { const s = Math.round(m * 60), H = Math.floor(s / 3600), M = Math.floor(s % 3600 / 60); return String(H).padStart(2, "0") + ":" + String(M).padStart(2, "0"); };
export const clockSec = m => { const s = Math.floor(m * 60 + 1e-6); return [s / 3600, s % 3600 / 60, s % 60].map(x => String(Math.floor(x)).padStart(2, "0")).join(":"); };

// cols: [{h, f(row), c(class)}]
export function table(cols, rows, { rowClass, onRow } = {}) {
  return h("table", {}, h("thead", {}, h("tr", {}, cols.map(c => h("th", { class: c.c }, c.h)))),
    h("tbody", {}, rows.map(r => h("tr", { class: rowClass?.(r), onclick: onRow && (() => onRow(r)) }, cols.map(c => h("td", { class: c.c }, c.f(r)))))));
}
export function seg(options, value, onpick, full = false) {
  const box = h("div", { class: "seg" + (full ? " full" : ""), role: "group" });
  const paint = v => [...box.children].forEach((b, i) => { b.classList.toggle("on", options[i][0] === v); b.setAttribute("aria-pressed", options[i][0] === v); });
  box.append(...options.map(([v, text]) => h("button", { type: "button", "data-v": String(v), onclick: () => { paint(v); onpick(v); } }, text)));
  paint(value); box.paint = paint; return box;
}
export const select = (options, value, onpick, attrs = {}) => h("select", { ...attrs, onchange: e => onpick(e.target.value) }, options.map(([v, text]) => h("option", { value: String(v), selected: String(v) === String(value) }, text)));
export const row = (label, control) => { const id = control.id || (control.id = "f" + Math.random().toString(36).slice(2, 8)); return h("div", { class: "row" }, h("label", { for: id }, label), control); };
export const ruleSeg = (value, onpick, full) => seg([["strict", t("strict")], ["nearest", t("nearest")]], value, onpick, full);
export const head = (title, sub) => h("div", { class: "head" }, h("h1", {}, title), sub && h("p", {}, sub));
export const box = (title, ...kids) => h("section", { class: "box" }, title && h("h2", {}, title), kids);
export const tag = (text, kind = "") => h("span", { class: "tag " + kind }, text);
// Where a result comes from: computed now / computed earlier on this computer / stored with the assignment.
export const origin = r => r?.pre ? tag(t("preDone", { s: num(r.elapsed_s, 1) }), "saved") : !r || !r.live ? tag(t("saved"), "saved") : tag(r.from_cache ? t("liveCached", { at: r.computed_at.slice(5, 16), s: num(r.elapsed_s, 1) }) : t("liveDone", { s: num(r.elapsed_s, 1) }), "live");
export const swatch = (kind, color) => {
  const s = { line: `width:20px;height:0;border-top:3px solid ${color};vertical-align:4px`, dash: `width:20px;height:0;border-top:3px dashed ${color};vertical-align:4px`, dot: `width:10px;height:10px;border-radius:50%;background:${color}`, ring: `width:10px;height:10px;border-radius:50%;border:2px solid ${color};background:#fff`, sq: `width:11px;height:11px;background:${color}`, osq: `width:11px;height:11px;border:2px solid ${color};background:#fff`,
    dia: `width:9px;height:9px;background:#fff;border:2px solid ${color};transform:rotate(45deg)`, hatch: `width:18px;height:11px;border:1px solid ${color};background:repeating-linear-gradient(45deg,${color} 0 1.5px,#fff 1.5px 5px)` }[kind];
  return h("i", { style: s });
};
export const legend = items => h("div", { class: "legend" }, items.map(([kind, color, text]) => h("span", {}, swatch(kind, color), text)));
export { t, lang };
