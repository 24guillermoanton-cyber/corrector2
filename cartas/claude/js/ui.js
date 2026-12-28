// Utilidades: DOM seguro (todo el texto entra como texto, nunca como HTML), navegación, formato y fotos.
import { LANGS } from './items.js';
export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(Infinity).filter((x) => x != null && x !== false));
  return el;
}
const ICONS = {
  scan: 'M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M8.5 7.5h7v9h-7z',
  chart: 'M4 19h16M5 14l4-4 4 3 6-7M19 6h-4M19 6v4', box: 'M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8',
  album: 'M6 4h12a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H6zM6 4v16M9.5 8h3v4h-3zM14.5 8h1.5M9.5 15.5h6.5',
  bell: 'M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15zM10 20.5h4', back: 'M15 5l-7 7 7 7', cam: 'M4 8h3l1.5-2.5h7L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1zM12 16.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z',
  x: 'M6 6l12 12M18 6L6 18',
};
export function icon(name) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(s.namespaceURI, 'path'); p.setAttribute('d', ICONS[name]); s.append(p);
  return s;
}
export const $ = (id) => document.getElementById(id);


export const money = (n, currency = 'EUR') => (n == null ? '—' : new Intl.NumberFormat('es-ES', { style: 'currency', currency, maximumFractionDigits: n >= 10000 ? 0 : 2 }).format(n));
export function ago(date) {
  const m = Math.round((Date.now() - new Date(date)) / 60000);
  if (m < 1) return 'ahora mismo';
  if (m < 60) return `hace ${m} min`;
  if (m < 48 * 60) return `hace ${Math.round(m / 60)} h`;
  return new Date(date).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
}
export const gradeName = (g) => (g === 'RAW' ? 'Raw' : g.replace('PSA', 'PSA '));
export const itemHref = (key) => `#/item/${encodeURIComponent(key)}`;

let timer;
export function toast(text) {
  $('toast').textContent = text; $('toast').classList.add('on');
  clearTimeout(timer); timer = setTimeout(() => $('toast').classList.remove('on'), 3500);
}
export const spinner = () => h('div', { class: 'spin', role: 'status', 'aria-label': 'Cargando' });
export const errorBox = (e, retry) => h('div', { class: 'note err stack' }, h('p', {}, e.message), retry && h('button', { class: 'btn thin', onclick: retry }, 'Reintentar'));
export const empty = (title, text, ...actions) => h('div', { class: 'empty' }, h('h3', {}, title), h('p', {}, text), actions);
export const external = (href, props, ...kids) => h('a', { href, target: '_blank', rel: 'noopener', ...props }, ...kids);

export function face(src, name, extra) {
  const alt = h('span', { class: 'alt' }, name);
  const box = h('span', { class: `face ${extra || ''}` }, alt);
  if (src) box.append(h('img', { src, alt: '', loading: 'lazy', onload: () => alt.remove(), onerror: (e) => e.target.remove() }));
  return box;
}
/** Navegación propia: dentro de Claude la dirección de la página no se puede cambiar con libertad. */
export const nav = {
  stack: ['#/cartas'], onroute: null,
  get here() { return this.stack.at(-1); },
  go(to, replace) { if (replace) this.stack.pop(); if (this.here !== to) this.stack.push(to); this.onroute?.(); },
  back(fallback) { if (this.stack.length > 1) this.stack.pop(); else this.stack = [fallback]; this.onroute?.(); },
};
document.addEventListener('click', (e) => {
  const a = e.target.closest?.('a[href^="#/"]');
  if (a && !e.defaultPrevented) { e.preventDefault(); nav.go(a.getAttribute('href')); }
});
export function topBar(title, back) {
  return h('header', { class: 'top' },
    back ? h('a', { class: 'icon-btn', href: back, 'aria-label': 'Volver', onclick: (e) => { e.preventDefault(); nav.back(back); } }, icon('back')) : h('h1', {}, title),
    h('a', { class: 'icon-btn', href: '#/avisos', 'aria-label': 'Avisos' }, icon('bell')));
}

const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch { /* navegación privada */ } } };
let langNow = store.get('lang');
export const langPref = { get: () => (LANGS[langNow] ? langNow : 'es'), set: (v) => { langNow = v; store.set('lang', v); } };
export const langSelect = (value, onchange, label = 'Idioma') => h('label', { class: 'lab grow' }, label,
  h('select', { onchange: (e) => onchange(e.target.value) }, Object.entries(LANGS).map(([k, v]) => h('option', { value: k, selected: k === value }, v))));

const toBlob = (c, quality) => new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('No se puede preparar la foto'))), 'image/jpeg', quality));
async function withImage(file, fn) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image(); img.src = url;
    try { await img.decode(); } catch { throw new Error('No se puede leer esa imagen'); }
    return await fn(img);
  } finally { URL.revokeObjectURL(url); }
}
/** Reduce la foto en el móvil: el JPEG sale derecho y sin datos de ubicación. */
export const shrink = (file, max, quality = 0.9) => withImage(file, (img) => {
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return toBlob(c, quality);
});
/** Las cuatro esquinas ampliadas en una sola imagen: Claude recibe cada foto reducida y así no pierde el detalle. */
export const corners = (file) => withImage(file, (img) => {
    const W = img.naturalWidth, H = img.naturalHeight, w = Math.round(W * 0.3), hh = Math.round(H * 0.26);
    const k = Math.min(1, 540 / Math.max(w, hh)), gap = 12;
    const cw = Math.round(w * k), ch = Math.round(hh * k);
    const c = document.createElement('canvas'); c.width = cw * 2 + gap; c.height = ch * 2 + gap;
    const g = c.getContext('2d'); g.fillStyle = '#f0f'; g.fillRect(0, 0, c.width, c.height);
    [[0, 0], [1, 0], [0, 1], [1, 1]].forEach(([x, y]) => g.drawImage(img, x * (W - w), y * (H - hh), w, hh, x * (cw + gap), y * (ch + gap), cw, ch));
    return toBlob(c, 0.92);
});
/** Abre el selector del iPhone (hacer foto o elegir de la fototeca). Resuelve null si se cancela. */
export const askPhoto = () => new Promise((resolve) => {
  const i = h('input', { type: 'file', accept: 'image/*', hidden: true });
  const done = (f) => { i.remove(); resolve(f || null); };
  i.addEventListener('change', () => done(i.files[0])); i.addEventListener('cancel', () => done(null));
  document.body.append(i); i.click();
});
export function modal(title, build) {
  const d = h('dialog', { 'aria-label': title, onclose: () => d.remove() });
  const close = () => d.close();
  d.append(h('div', { class: 'row' }, h('h3', { class: 'grow' }, title), h('button', { class: 'icon-btn', 'aria-label': 'Cerrar', onclick: close }, icon('x'))), h('div', { class: 'stack' }, build(close)));
  document.body.append(d); d.showModal();
  return d;
}

export const ask = (title, text, yes) => new Promise((resolve) => {
  const d = modal(title, (close) => [h('p', {}, text), h('div', { class: 'row' }, h('button', { class: 'btn grow', onclick: close }, 'Cancelar'), h('button', { class: 'btn main grow', onclick: () => { resolve(true); close(); } }, yes))]);
  d.addEventListener('close', () => resolve(false));
});
export const waiting = (text) => h('div', { class: 'panel wait', role: 'status' }, spinner(), h('p', {}, text));
