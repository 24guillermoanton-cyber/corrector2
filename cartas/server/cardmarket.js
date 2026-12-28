// Producto sellado: catálogo y guía de precios públicos que Cardmarket publica a diario.
// Se pregunta cada 5 minutos con If-None-Match: solo se descarga cuando hay fichero nuevo.
import { SourceError } from './http.js';

const BASE = 'https://downloads.s3.cardmarket.com/productCatalog';
const FILES = { products: `${BASE}/productList/products_nonsingles_6.json`, prices: `${BASE}/priceGuide/price_guide_6.json` };

const state = { products: null, prices: null, checkedAt: 0, pending: null };

async function fetchFile(kind) {
  const prev = state[kind];
  const res = await fetch(FILES[kind], {
    headers: prev?.etag ? { 'if-none-match': prev.etag } : {}, signal: AbortSignal.timeout(60_000),
  }).catch((e) => { throw new SourceError('No se pudo conectar con Cardmarket', 0, e); });
  if (res.status === 304) { await res.body?.cancel(); return; }
  if (!res.ok) throw new SourceError(`Cardmarket respondió ${res.status}`, res.status);
  const etag = res.headers.get('etag');
  state[kind] = { ...index(kind, await res.json()), etag };
}

export function index(kind, json) {
  if (kind === 'products') {
    const list = json.products.map((p) => ({
      id: p.idProduct, name: p.name, category: p.categoryName || '', type: classify(p.name, p.categoryName), added: p.dateAdded,
    })).filter((p) => p.type);
    return { list, byId: new Map(list.map((p) => [p.id, p])), createdAt: json.createdAt };
  }
  // El fichero trae también las cartas sueltas (categoría 51): esas llegan por TCGdex y aquí solo ocuparían memoria.
  return { byId: new Map(json.priceGuides.filter((g) => g.idCategory !== 51).map((g) => [g.idProduct, g])), createdAt: json.createdAt };
}

const TYPES = [
  ['upc', /ultra[- ]premium|super[- ]premium/i],
  ['etb', /elite trainer|trainer box|\betb\b/i],
  ['display', /booster box|display|booster bundle|half booster/i],
  ['tin', /\btins?\b/i],
  ['blister', /blister/i],
  ['sobre', /booster/i],
  ['caja', /collection|premium|box|chest|calendar|case/i],
];
export function classify(name, category = '') {
  // Accesorios y lotes sueltos no son producto sellado.
  if (/sleeve|binder|album|dice|coin|playmat|deck box|toploader|empty|code card|online code/i.test(`${name} ${category}`)) return null;
  for (const [type, re] of TYPES) if (re.test(name)) return type;
  for (const [type, re] of TYPES) if (re.test(category)) return type;
  return /deck/i.test(`${name} ${category}`) ? 'mazo' : 'otro';
}

export async function refresh(force = false) {
  if (!force && state.products && state.prices && Date.now() - state.checkedAt < 5 * 60_000) return;
  state.pending ??= Promise.all([fetchFile('products'), fetchFile('prices')])
    .then(() => { state.checkedAt = Date.now(); })
    .finally(() => { state.pending = null; });
  try { await state.pending; } catch (e) {
    if (!state.products) throw e; // con datos previos se sigue sirviendo lo último conocido
  }
}

export function loadForTest(products, prices) {
  state.products = index('products', products); state.prices = index('prices', prices); state.checkedAt = Date.now();
}

const SYNONYMS = [
  [/\b(etb|caja (de )?(entrenador|élite|elite)( élite| elite)?)\b/gi, 'elite trainer box'],
  [/\b(upc|ultra ?premium|ultrapremium)\b/gi, 'ultra-premium'],
  [/\b(sobres?)\b/gi, 'booster'], [/\b(latas?)\b/gi, 'tin'], [/\b(colecci[oó]n)\b/gi, 'collection'],
];
const fold = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

const extra = (p, words) => fold(p.name).split(' ').length - words.length;

export async function searchSealed(q, type) {
  await refresh();
  let text = q || '';
  for (const [re, to] of SYNONYMS) text = text.replace(re, to);
  const words = fold(text).split(' ').filter(Boolean);
  return state.products.list
    .filter((p) => (!type || p.type === type) && words.every((w) => fold(p.name).includes(w)))
    // Con texto, primero el nombre más ajustado (la ETB antes que la caja de 10 ETB); sin texto, lo más nuevo.
    .sort((a, b) => (words.length ? extra(a, words) - extra(b, words) : 0) || String(b.added).localeCompare(String(a.added)) || b.id - a.id)
    .slice(0, 80)
    .map((p) => ({ ...p, price: guide(p.id)?.trend ?? guide(p.id)?.low ?? null }));
}

export async function getSealed(id) {
  await refresh();
  const p = state.products.byId.get(id);
  return p ? { ...p, cardmarket: guide(id) } : null;
}

const num = (v) => (typeof v === 'number' && v > 0 ? v : null);
function guide(id) {
  const g = state.prices?.byId.get(id);
  if (!g) return null;
  return {
    currency: 'EUR', updated: state.prices.createdAt, idProduct: id,
    low: num(g.low), trend: num(g.trend), avg: num(g.avg), avg1: num(g.avg1), avg7: num(g.avg7), avg30: num(g.avg30),
  };
}

/** Guarda la tendencia del día de todo el producto sellado: cualquier artículo tiene historial aunque nadie lo siguiera. */
let savedDay = '';
export async function saveDaily(db) {
  await refresh();
  const day = String(state.prices.createdAt).slice(0, 10);
  if (day === savedDay || !/^\d{4}-\d\d-\d\d$/.test(day)) return;
  const prices = {};
  for (const p of state.products.list) { const t = num(state.prices.byId.get(p.id)?.trend); if (t) prices[p.id] = t; }
  await db.query('INSERT INTO sealed_daily(day, prices) VALUES($1,$2::jsonb) ON CONFLICT (day) DO UPDATE SET prices=EXCLUDED.prices', [day, JSON.stringify(prices)]);
  savedDay = day;
}

export const productUrl = (idProduct) => `https://www.cardmarket.com/es/Pokemon/Products?idProduct=${idProduct}`;
export const searchUrl = (q) => `https://www.cardmarket.com/es/Pokemon/Products/Search?searchString=${encodeURIComponent(q)}`;
