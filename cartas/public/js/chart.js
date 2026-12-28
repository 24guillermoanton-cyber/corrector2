import { h, money } from './ui.js';

const NS = 'http://www.w3.org/2000/svg';
const s = (tag, attrs, text) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); if (text != null) e.textContent = text; return e; };
const SERIES = { mejor: ['Más barato', 'var(--series-1)'], mercado: ['Valor de mercado', 'var(--series-2)'], ventas: ['Ventas cerradas', 'var(--series-1)'] };
const H = 190, TOP = 18, BOTTOM = 24, LEFT = 4, RIGHT = 54;

function scale(values) {
  let lo = Math.min(...values), hi = Math.max(...values);
  const pad = (hi - lo) * 0.12 || hi * 0.08 || 1; lo = Math.max(0, lo - pad); hi += pad;
  return { lo, hi, y: (v) => TOP + (1 - (v - lo) / (hi - lo)) * (H - TOP - BOTTOM) };
}
function frame(svg, W, sc, cur) {
  for (const f of [0.08, 0.5, 0.92]) {
    const v = sc.lo + (sc.hi - sc.lo) * f;
    svg.append(s('line', { x1: LEFT, x2: W - RIGHT, y1: sc.y(v), y2: sc.y(v), stroke: 'var(--line)' }), s('text', { x: W, y: sc.y(v) + 4, 'text-anchor': 'end' }, short(v, cur)));
  }
}
const short = (v, cur = 'EUR') => `${v >= 100 ? Math.round(v).toLocaleString('es-ES') : v.toLocaleString('es-ES', { maximumFractionDigits: v < 10 ? 2 : 1 })} ${cur === 'USD' ? '$' : '€'}`;
const day = (t, withTime) => new Date(t).toLocaleString('es-ES', { day: 'numeric', month: 'short', ...(withTime && { hour: '2-digit', minute: '2-digit' }) });

/** Historial propio: línea escalonada, porque el precio se mantiene hasta que se registra otro. */
function historyChart(hist, days, cur = 'EUR') {
  const from = days ? Date.now() - days * 86400000 : 0;
  const data = Object.entries(hist).map(([k, pts]) => [k, pts.map((p) => ({ t: +new Date(p.at), v: p.price })).filter((p) => p.t >= from)]).filter(([, p]) => p.length);
  if (!data.length) return h('p', { class: 'dim' }, 'Todavía no hay precios guardados en este periodo.');
  const box = h('div', { class: 'chart', tabindex: 0, role: 'img', 'aria-label': 'Evolución del precio. Los datos están en la tabla.' });
  const now = Date.now();
  const draw = () => {
    const W = box.clientWidth || 320; box.replaceChildren();
    const all = data.flatMap(([, p]) => p); const sc = scale(all.map((p) => p.v));
    const t0 = Math.min(...all.map((p) => p.t)); const span = Math.max(now - t0, 3600000);
    const x = (t) => LEFT + ((t - t0) / span) * (W - LEFT - RIGHT);
    const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, height: H }); frame(svg, W, sc, cur);
    const sameDay = day(t0) === day(now);
    svg.append(s('text', { x: LEFT, y: H - 4 }, day(t0, sameDay)), s('text', { x: W - RIGHT, y: H - 4, 'text-anchor': 'end' }, 'ahora'));
    for (const [k, pts] of data) {
      let d = `M${x(pts[0].t)} ${sc.y(pts[0].v)}`;
      for (const p of pts.slice(1)) d += `H${x(p.t)}V${sc.y(p.v)}`;
      svg.append(s('path', { d: `${d}H${x(now)}`, fill: 'none', stroke: SERIES[k][1], 'stroke-width': 2, 'stroke-linejoin': 'round' }),
        s('circle', { cx: x(now), cy: sc.y(pts.at(-1).v), r: 4.5, fill: SERIES[k][1], stroke: 'var(--panel)', 'stroke-width': 2 }));
    }
    const hair = s('line', { y1: TOP, y2: H - BOTTOM, stroke: 'var(--ink-2)', visibility: 'hidden' }); svg.append(hair);
    const tip = h('div', { class: 'tip', hidden: true }); box.append(svg, tip);
    const times = [...new Set(all.map((p) => p.t))].sort((a, b) => a - b); let at = times.length - 1;
    const show = (t) => {
      hair.setAttribute('x1', x(t)); hair.setAttribute('x2', x(t)); hair.setAttribute('visibility', 'visible');
      tip.replaceChildren(h('div', {}, day(t, true)), ...data.map(([k, pts]) => { const p = pts.filter((q) => q.t <= t).at(-1); return p && h('div', {}, h('span', { class: 'key', style: `background:${SERIES[k][1]}` }), h('b', {}, money(p.v, cur)), ` ${SERIES[k][0]}`); }).filter(Boolean));
      tip.hidden = false; tip.style.left = `${Math.min(Math.max(0, x(t) - tip.offsetWidth / 2), W - tip.offsetWidth)}px`;
    };
    const hide = () => { tip.hidden = true; hair.setAttribute('visibility', 'hidden'); };
    const move = (e) => { const px = e.clientX - box.getBoundingClientRect().left; at = times.reduce((b, t, i) => (Math.abs(x(t) - px) < Math.abs(x(times[b]) - px) ? i : b), 0); show(times[at]); };
    box.onpointermove = move; box.onpointerdown = move; box.onpointerleave = hide; box.onblur = hide; box.onfocus = () => show(times[at]);
    box.onkeydown = (e) => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (d) { e.preventDefault(); at = Math.min(times.length - 1, Math.max(0, at + d)); show(times[at]); } };
  };
  new ResizeObserver(draw).observe(box);
  const rows = data.flatMap(([k, pts]) => pts.map((p) => ({ ...p, k }))).sort((a, b) => b.t - a.t).slice(0, 60);
  return h('div', {}, box,
    h('div', { class: 'legend' }, data.map(([k]) => h('span', {}, h('span', { class: 'key', style: `background:${SERIES[k][1]}` }), SERIES[k][0]))),
    h('details', { class: 'small' }, h('summary', { class: 'link' }, 'Ver los datos en tabla'), h('table', {}, h('tbody', {}, rows.map((r) => h('tr', {}, h('td', {}, `${day(r.t, true)} · ${SERIES[r.k][0]}`), h('td', {}, money(r.v, cur))))))));
}

/** Medias que publica Cardmarket: no son días sueltos, y por eso el eje dice "media". */
function averagesChart(cm) {
  const pts = [['Media 30 días', cm.avg30], ['Media 7 días', cm.avg7], ['Media 1 día', cm.avg1], ['Tendencia hoy', cm.trend]].filter(([, v]) => v);
  const box = h('div', { class: 'chart', role: 'img', 'aria-label': pts.map(([k, v]) => `${k}: ${money(v)}`).join('. ') });
  new ResizeObserver(() => {
    const W = box.clientWidth || 320, sc = scale(pts.map((p) => p[1])), step = W / pts.length;
    const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, height: H });
    const x = (i) => step * (i + 0.5);
    svg.append(s('line', { x1: 0, x2: W, y1: H - BOTTOM, y2: H - BOTTOM, stroke: 'var(--line)' }), s('path', { d: pts.map((p, i) => `${i ? 'L' : 'M'}${x(i)} ${sc.y(p[1])}`).join(''), fill: 'none', stroke: 'var(--series-2)', 'stroke-width': 2 }));
    pts.forEach(([k, v], i) => svg.append(s('text', { x: x(i), y: sc.y(v) - 11, 'text-anchor': 'middle', class: 'val' }, short(v)), s('circle', { cx: x(i), cy: sc.y(v), r: 5, fill: 'var(--series-2)', stroke: 'var(--panel)', 'stroke-width': 2 }), s('text', { x: x(i), y: H - 6, 'text-anchor': 'middle', style: 'font-size:11px' }, k)));
    box.replaceChildren(svg);
  }).observe(box);
  return h('div', {}, box, h('p', { class: 'small dim' }, 'Medias de venta publicadas por Cardmarket. Mezclan idiomas y estados.'));
}

export function priceChart(view) {
  const cm = view.market.cardmarket;
  const hasAvg = cm && [cm.avg30, cm.avg7, cm.avg1, cm.trend].filter(Boolean).length >= 2;
  const first = Math.min(...Object.values(view.history).flat().map((p) => +new Date(p.at)));
  const tabs = [hasAvg && ['Resumen', () => averagesChart(cm)], ['7 días', () => historyChart(view.history, 7)], ['30 días', () => historyChart(view.history, 30)], ['Todo', () => historyChart(view.history, 0)], view.sales?.series.length > 1 && ['Ventas', () => h('div', {}, historyChart({ ventas: view.sales.series }, 0, 'USD'), h('p', { class: 'small dim' }, 'Precio medio diario de ventas cerradas en Estados Unidos, en dólares. Casi siempre edición inglesa.'))]].filter(Boolean);
  const start = view.sales?.series.length > 1 && !(Date.now() - first > 2 * 86400000) ? tabs.length - 1 : hasAvg && !(Date.now() - first > 2 * 86400000) ? 0 : tabs.length - 1;
  const body = h('div');
  const seg = h('div', { class: 'seg' }, tabs.map(([name, make], i) => h('button', { 'aria-pressed': String(i === start), onclick: (e) => { for (const b of seg.children) b.setAttribute('aria-pressed', String(b === e.currentTarget)); body.replaceChildren(make()); } }, name)));
  body.append(tabs[start][1]());
  return h('div', { class: 'panel' }, seg, body, first < Infinity && h('p', { class: 'small dim' }, `Tu historial de este artículo empezó el ${new Date(first).toLocaleDateString('es-ES', { day: 'numeric', month: 'long' })}.`));
}
