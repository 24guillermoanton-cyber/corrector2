// Prepara los datos de la versión que vive dentro de Claude (cartas/claude).
//   node --use-env-proxy construir.mjs <carpeta de salida>
// Deja la app completa: el código y, en d/, el catálogo, los precios de hoy y la foto del día para el gráfico (d/h/<día>-<0..3>.json).
// datos/fichas.json.gz guarda lo ya leído de TCGdex: solo se piden las cartas nuevas o sin precio de las últimas colecciones.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { classify } from '../server/cardmarket.js';
import { LANGS } from '../server/items.js';

const ROOT = path.resolve(process.argv[2] || 'salida');
const OUT = path.join(ROOT, 'd');
const HERE = import.meta.dirname;
const CODE = { 'index.html': 'index.html', 'extra.css': 'extra.css', js: 'js', 'style.css': '../public/style.css', 'js/chart.js': '../public/js/chart.js', 'js/items.js': '../server/items.js', 'js/advice.js': '../server/advice.js' };
fs.mkdirSync(ROOT, { recursive: true });
for (const [to, from] of Object.entries(CODE)) fs.cpSync(path.join(HERE, from), path.join(ROOT, to), { recursive: true });
if (process.argv.includes('--solo-codigo')) process.exit(0);
const CACHE = path.join(HERE, 'datos/fichas.json.gz');
const API = 'https://api.tcgdex.net/v2';
const CM = 'https://downloads.s3.cardmarket.com/productCatalog';
const HIST_MIN = 3; // por debajo de 3 € el historial diario no aporta y multiplica el tamaño

async function get(url, tries = 3) {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(120_000) });
      if (r.status === 404) return null;
      if (!r.ok) throw new Error(`${r.status} ${url}`);
      return await r.json();
    } catch (e) { if (i >= tries) throw e; await new Promise((s) => setTimeout(s, 1500 * i)); }
  }
}
const num = (v) => (typeof v === 'number' && v > 0 ? v : 0);
const setOf = (id) => id.slice(0, id.lastIndexOf('-'));

const langs = Object.keys(LANGS);
const [pocket, singles, products, guide, ...lists] = await Promise.all([
  get(`${API}/en/series/tcgp`), get(`${CM}/productList/products_singles_6.json`), get(`${CM}/productList/products_nonsingles_6.json`), get(`${CM}/priceGuide/price_guide_6.json`),
  ...langs.map(async (l) => [l, (await get(`${API}/${l}/cards`)) || [], (await get(`${API}/${l}/sets`)) || []]),
]);
const digital = new Set((pocket?.sets || []).map((s) => s.id)); // Pokémon Pocket: cartas del móvil, no se compran
const real = (id) => !digital.has(setOf(id));

// ---------- Fichas (rareza e idProduct de Cardmarket) ----------
const cards = fs.existsSync(CACHE) ? JSON.parse(zlib.gunzipSync(fs.readFileSync(CACHE))) : {};
const byLang = Object.fromEntries(lists.map(([l, c, s]) => [l, { cards: c.filter((x) => real(x.id)), sets: s.filter((x) => !digital.has(x.id)) }]));
const recent = new Set(['en', 'ja'].flatMap((l) => byLang[l].sets.slice(-6).map((s) => s.id)));
const todo = [];
const seen = new Set();
for (const l of ['en', 'ja', 'fr']) for (const c of byLang[l].cards) {
  if (seen.has(c.id)) continue; seen.add(c.id);
  if (!cards[c.id] || (!cards[c.id][0] && recent.has(setOf(c.id)))) todo.push([l, c.id]);
}
let at = 0, failed = 0;
await Promise.all(Array.from({ length: 16 }, async () => {
  while (at < todo.length) {
    const [l, id] = todo[at++];
    try {
      const j = await get(`${API}/${l}/cards/${encodeURIComponent(id)}`);
      if (j) cards[id] = [j.pricing?.cardmarket?.idProduct || 0, j.rarity || '', (j.variants_detailed || []).map((v) => [v.type, v.thirdParty?.cardmarket || 0, [].concat(v.stamp || []).join('+'), v.size || ''])];
    } catch { failed++; }
  }
}));
if (todo.length) fs.writeFileSync(CACHE, zlib.gzipSync(JSON.stringify(cards), { level: 9 }));

// ---------- Salida ----------
fs.mkdirSync(path.join(OUT, 'h'), { recursive: true });
const write = (name, data) => fs.writeFileSync(path.join(OUT, `${name}.json`), JSON.stringify(data));

// Nombre en inglés de las cartas que no existen en inglés (japonesas…): permite buscarlas como «Charizard».
const english = new Set(byLang.en.cards.map((c) => c.id));
const nameOf = new Map(singles.products.map((p) => [p.idProduct, p.name.split(' [')[0].trim()]));

// A veces TCGdex apunta dos cartas de una colección a la misma ficha de Cardmarket (la holo y la normal con igual nombre).
// Si en esa expansión hay tantas fichas con ese nombre como cartas, se reparten por orden de número. Si no, la que
// no se puede asegurar se queda sin precio: mejor ninguno que el de otra carta.
const product = new Map(singles.products.map((p) => [p.idProduct, p]));
const enCard = new Map(byLang.en.cards.map((c) => [c.id, c]));
const plain = (n) => n.normalize('NFD').replace(/[^a-z0-9]/gi, '').toLowerCase();
const mainOf = (id) => cards[id][0] || cards[id][2].find((v) => v[1])?.[1] || 0;
const mains = new Map(Object.keys(cards).map((id) => [id, mainOf(id)]));
const tally = (list, key) => { const m = new Map(); for (const x of list) { const k = key(x); if (k) (m.get(k) || m.set(k, []).get(k)).push(x); } return m; };
const inSet = tally(mains.keys(), setOf);
// Colecciones enteras enlazadas a otra (los nombres no coinciden): sus precios no valen.
const alien = (id) => { const a = enCard.get(id) && plain(enCard.get(id).name), b = a && product.get(mains.get(id)) && plain(product.get(mains.get(id)).name.split(' [')[0]); return Boolean(a && b) && !a.includes(b) && !b.includes(a); };
const ajenas = [...inSet].filter(([, l]) => l.filter(alien).length >= 10).map(([set]) => set);
for (const set of ajenas) for (const id of inSet.get(set)) mains.set(id, 0);
const byExp = tally(singles.products, (p) => `${p.idExpansion}/${plain(p.name.split(' [')[0])}`);
const home = new Map([...inSet].map(([set, l]) => [set, [...tally(l, (id) => product.get(mains.get(id))?.idExpansion)].sort((a, b) => b[1].length - a[1].length)[0]?.[0]]));
const byNumber = (a, b) => String(enCard.get(a).localId).localeCompare(String(enCard.get(b).localId), 'en', { numeric: true });
const fixes = { repartidas: 0, sinPrecio: 0, acierto: 0, control: 0 };
for (const [cm, l] of tally(mains.keys(), (id) => mains.get(id))) {
  if (l.length < 2) continue;
  const exp = product.get(cm)?.idExpansion;
  const local = l.filter((id) => home.get(setOf(id)) === exp);
  for (const id of l) if (!local.includes(id) && local.length) { mains.set(id, 0); fixes.sinPrecio++; }
  if (new Set(local.map(setOf)).size !== 1 || local.length < 2) continue; // la misma colección repetida en otra región: es la misma carta
  for (const id of local) mains.set(id, -cm);
}
for (const [set, l] of inSet) for (const [name, group] of tally(l.filter((id) => enCard.has(id)), (id) => plain(enCard.get(id).name))) {
  const found = (byExp.get(`${home.get(set)}/${name}`) || []).map((p) => p.idProduct).sort((a, b) => a - b);
  const fits = group.length === found.length;
  if (!group.some((id) => mains.get(id) < 0)) {
    if (fits && group.length > 1) group.sort(byNumber).forEach((id, i) => { fixes.control++; if (mains.get(id) === found[i]) fixes.acierto++; });
    continue;
  }
  // El reparto tiene que cuadrar con todo lo que ya se sabía de ese grupo.
  const agrees = fits && group.sort(byNumber).every((id, i) => (mains.get(id) > 0 ? mains.get(id) === found[i] : true)) && group.some((id, i) => mains.get(id) === -found[i]);
  group.forEach((id, i) => { if (mains.get(id) < 0 && agrees) { mains.set(id, found[i]); fixes.repartidas++; } });
}
for (const [id, cm] of mains) if (cm < 0) { mains.set(id, 0); fixes.sinPrecio++; }

const used = new Set();
const rar = []; const ids = {};
for (const [id, [cm, rarity, vars]] of Object.entries(cards)) {
  let r = rar.indexOf(rarity); if (r < 0) r = rar.push(rarity) - 1;
  const types = new Set(vars.map((v) => v[0]));
  const main = mains.get(id);
  if (main) used.add(main);
  // Otras versiones con ficha propia en Cardmarket: sellos de liga, tamaño gigante, primera edición…
  const other = [];
  for (const [type, pid, stamp, size] of vars) {
    if (!pid || pid === main || pid === cm || other.some((o) => o[1] === pid)) continue;
    other.push([[size && size !== 'standard' ? size : '', type, stamp].filter(Boolean).join(' · '), pid]); used.add(pid);
  }
  const flags = (types.has('normal') ? 1 : 0) | (types.has('holo') ? 2 : 0) | (types.has('reverse') ? 4 : 0);
  const name = english.has(id) ? '' : nameOf.get(main) || '';
  ids[id] = name ? [main, r, flags, other.length ? other : 0, name] : other.length ? [main, r, flags, other] : [main, r, flags];
}
write('ids', { rar, ids });

for (const l of langs) {
  const { cards: cs, sets } = byLang[l];
  const c = {};
  for (const x of cs) (c[setOf(x.id)] ||= []).push(x.id === `${setOf(x.id)}-${x.localId}` ? [x.localId, x.name] : [x.localId, x.name, x.id]);
  write(`n-${l}`, { s: sets.filter((s) => c[s.id]).map((s) => [s.id, s.name, s.cardCount?.official || 0]), c });
}

const sealed = products.products.map((p) => [p.idProduct, p.name, classify(p.name, p.categoryName), String(p.dateAdded).slice(0, 10)]).filter((p) => p[2]);
for (const p of sealed) used.add(p[0]);
write('sellado', sealed);

const day = String(guide.createdAt).slice(0, 10);
if (!/^\d{4}-\d\d-\d\d$/.test(day)) throw new Error(`Fecha rara en Cardmarket: ${guide.createdAt}`);
const prices = {}; const shard = [{}, {}, {}, {}];
for (const g of guide.priceGuides) {
  if (!used.has(g.idProduct)) continue;
  const n = [g.low, g.trend, g.avg1, g.avg7, g.avg30].map(num), h = [g['low-holo'], g['trend-holo'], g['avg1-holo'], g['avg7-holo'], g['avg30-holo']].map(num);
  if (![...n, ...h].some(Boolean)) continue;
  prices[g.idProduct] = h.some(Boolean) ? [...n, ...h] : n;
  const t = [n[1], h[1]];
  if (Math.max(...t) >= HIST_MIN) shard[g.idProduct % 4][g.idProduct] = t[1] ? t : t[0];
}
write('precios', { at: guide.createdAt, p: prices });
shard.forEach((s, i) => write(`h/${day}-${i}`, s));
const n = Object.keys(ids).length;
if (n < 25000 || Object.keys(prices).length < 25000) throw new Error('Faltan datos: no publiques esta salida');
console.log(JSON.stringify({ dia: day, cartas: n, conPrecio: Object.values(ids).filter((x) => prices[x[0]]).length, sellado: sealed.length, precios: Object.keys(prices).length, nuevas: todo.length, corregidas: fixes, ajenas, fallos: failed }));
