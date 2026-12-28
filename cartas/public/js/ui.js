// Utilidades: DOM seguro (todo el texto entra como texto, nunca como HTML), API, formato y fotos.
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

export const app = { meta: null, onLogout: null };
export async function api(path, { method = 'GET', body } = {}) {
  let res;
  try {
    res = await fetch(`/api${path}`, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch { throw new Error('Sin conexión con el servidor'); }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== '/login') app.onLogout?.();
  if (!res.ok) { const e = new Error(data.error || 'Algo ha fallado'); e.status = res.status; throw e; }
  return data;
}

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
export function topBar(title, back) {
  return h('header', { class: 'top' },
    back ? h('a', { class: 'icon-btn', href: back, 'aria-label': 'Volver', onclick: (e) => { if (history.length > 1) { e.preventDefault(); history.back(); } } }, icon('back')) : h('h1', {}, title),
    h('a', { class: 'icon-btn', href: '#/avisos', 'aria-label': 'Avisos' }, icon('bell')));
}

export const langPref = { get: () => localStorage.getItem('lang') || 'es', set: (v) => localStorage.setItem('lang', v) };
export const langSelect = (value, onchange, label = 'Idioma') => h('label', { class: 'lab grow' }, label,
  h('select', { onchange: (e) => onchange(e.target.value) }, Object.entries(app.meta.langs).map(([k, v]) => h('option', { value: k, selected: k === value }, v))));

/** Reduce la foto en el móvil: el JPEG sale derecho y sin datos de ubicación. */
export async function shrink(file, max, quality = 0.9) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image(); img.src = url;
    try { await img.decode(); } catch { throw new Error('No se puede leer esa imagen'); }
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', quality);
  } finally { URL.revokeObjectURL(url); }
}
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
