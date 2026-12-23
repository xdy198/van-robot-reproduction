// ECharts defaults. Colours are bound to the source of the data and never change between pages.
export const C = { strict: "#1d2bd8", nearest: "#7a8cf5", paper: "#6b7280", van: "#c2570c", robot: "#00917c", ink: "#14161f", ink2: "#4a4f5e", line: "#d5d8e0", line2: "#e9ebf0" };
export const MARK = { strict: "circle", nearest: "triangle", paper: "diamond" }, DASH = { strict: "solid", nearest: "dotted", paper: "dashed" };
const live = new Set();
export function chart(el, option) {
  const font = getComputedStyle(document.body).fontFamily, c = echarts.init(el, null, { renderer: "svg" });
  const set = o => c.setOption({ animation: false, textStyle: { fontFamily: font, fontSize: 13, color: C.ink }, ...o }, true);
  set(option); const ro = new ResizeObserver(() => c.resize()); ro.observe(el);
  const me = { c, set, dispose() { ro.disconnect(); c.dispose(); live.delete(me); } }; live.add(me); return me;
}
export const disposeCharts = () => [...live].forEach(x => x.dispose());
const text = { color: C.ink2, fontSize: 13 };
export const axis = (name, o = {}) => ({ name, nameLocation: "middle", nameTextStyle: { ...text, color: C.ink }, axisLabel: { ...text, ...(o.axisLabel || {}) }, axisLine: { show: true, lineStyle: { color: C.ink2 } }, axisTick: { lineStyle: { color: C.ink2 } }, splitLine: { lineStyle: { color: C.line2 } }, ...Object.fromEntries(Object.entries(o).filter(([k]) => k !== "axisLabel")) });
export const tooltip = (o = {}) => ({ confine: true, borderColor: C.ink2, borderWidth: 1, borderRadius: 0, padding: [6, 10], textStyle: { color: C.ink, fontSize: 13 }, extraCssText: "box-shadow:none", ...o });
export const legendTop = (o = {}) => ({ top: 0, left: 0, itemWidth: 26, itemHeight: 10, itemGap: 18, textStyle: { color: C.ink, fontSize: 13 }, ...o });
export const legendDots = (o = {}) => legendTop({ itemWidth: 13, itemHeight: 12, ...o });
export const lineOf = (key, name, data, o = {}) => ({ type: "line", name, data, symbol: MARK[key], symbolSize: key === "paper" ? 11 : 9, color: C[key], lineStyle: { width: 2, type: DASH[key], color: C[key] }, itemStyle: key === "paper" ? { color: "#fff", borderColor: C.paper, borderWidth: 2 } : { color: C[key] }, ...o });
/** Error bars: data = [[category index, low, high], ...]; dx shifts them sideways in pixels. */
export const whiskers = (name, color, data, { dx = 0, horizontal = false, cap = 5 } = {}) => ({ type: "custom", name, silent: true, z: 1, data, encode: horizontal ? { y: 0, x: [1, 2] } : { x: 0, y: [1, 2] }, tooltip: { show: false }, itemStyle: { color },
  renderItem: (p, api) => { const i = api.value(0), a = api.coord(horizontal ? [api.value(1), i] : [i, api.value(1)]), b = api.coord(horizontal ? [api.value(2), i] : [i, api.value(2)]), s = { stroke: color, lineWidth: 2 };
    const L = (x1, y1, x2, y2) => ({ type: "line", shape: { x1, y1, x2, y2 }, style: s });
    return { type: "group", children: horizontal ? [L(a[0], a[1] + dx, b[0], b[1] + dx), L(a[0], a[1] + dx - cap, a[0], a[1] + dx + cap), L(b[0], b[1] + dx - cap, b[0], b[1] + dx + cap)] : [L(a[0] + dx, a[1], b[0] + dx, b[1]), L(a[0] + dx - cap, a[1], a[0] + dx + cap, a[1]), L(b[0] + dx - cap, b[1], b[0] + dx + cap, b[1])] }; } });
