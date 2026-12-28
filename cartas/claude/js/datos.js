// Catálogo y precios (ficheros que viajan con la página), más lo que guarda cada persona (base de datos y fotos de Claude).
import { LANGS, parseKey, UserError } from './items.js';

// ---------- Ficheros ----------
const files = {};
const json = (name) => (files[name] ??= fetch(`./d/${name}.json`).then((r) => {
  if (r.status === 404) return null;
  if (!r.ok) throw new Error('No se han podido cargar los datos. Comprueba la conexión.');
  return r.json();
}).catch((e) => { delete files[name]; throw e; }));

export const fold = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[’']/g, '').replace(/\s+/g, ' ').trim();
export const normNumber = (n) => String(n ?? '').toLowerCase().replace(/^([a-z]*)0+(?=\d)/, '$1');
const setOf = (id) => id.slice(0, id.lastIndexOf('-'));
// Si una colección no está traducida, se enseña en inglés (o en japonés para las asiáticas).
const ASIA = new Set(['ja', 'ko', 'zh-tw', 'zh-cn', 'id', 'th']);
const baseOf = (lang) => (ASIA.has(lang) ? 'ja' : 'en');

const catalogs = {};
export function catalog(lang) {
  return (catalogs[lang] ??= (async () => {
    const [own, base, en, meta] = await Promise.all([json(`n-${lang}`), json(`n-${baseOf(lang)}`), json('n-en'), json('ids')]);
    const enName = new Map();
    for (const [set, list] of Object.entries(en.c)) for (const [n, name, id] of list) enName.set(id || `${set}-${n}`, name);
    const sets = new Map(); const cards = new Map();
    const names = new Map(own.s.map((s) => [s[0], s]));
    const order = [...base.s, ...own.s.filter((s) => !base.s.some((b) => b[0] === s[0]))];
    for (const b of order) {
      const s = names.get(b[0]) || b;
      const mine = new Map((own.c[b[0]] || []).map((c) => [c[2] || `${b[0]}-${c[0]}`, c]));
      const all = new Map((base.c[b[0]] || []).map((c) => [c[2] || `${b[0]}-${c[0]}`, c]));
      for (const [id, c] of mine) all.set(id, c);
      const set = { id: b[0], name: s[1], official: s[2] || b[2] || 0, translated: names.has(b[0]), cards: [] };
      for (const [id, c] of all) {
        const m = meta.ids[id];
        const card = { id, number: c[0], name: c[1], en: enName.get(id) || m?.[4] || '', set, translated: mine.has(id), cm: m?.[0] || 0, rarity: m ? meta.rar[m[1]] : '', flags: m?.[2] || 0, other: m?.[3] || [] };
        card.text = fold(`${card.name} ${card.en}`);
        set.cards.push(card); cards.set(id, card);
      }
      sets.set(set.id, set);
    }
    return { sets, cards };
  })().catch((e) => { delete catalogs[lang]; throw e; }));
}

/** "charizard 199/165" → { name: "charizard", number: "199", total: 165 } */
export function splitQuery(q) {
  const m = q.trim().match(/^(.*?)(?:\s*#?\s*([A-Za-z]{0,5}\d{1,4}[a-z]?)(?:\s*\/\s*([A-Za-z]{0,5}\d{1,4}))?)?$/);
  if (!m || !m[2]) return { name: q.trim(), number: null, total: null };
  return { name: m[1].trim(), number: m[2], total: Number(m[3]) || null };
}
export async function searchCards(lang, q) {
  const [{ cards }, prices] = await Promise.all([catalog(lang), json('precios')]);
  const { name, number, total } = splitQuery(q);
  const has = (c, words) => words.every((w) => c.text.includes(w));
  const all = [...cards.values()];
  const words = fold(name).split(' ').filter(Boolean);
  let list = number ? all.filter((c) => normNumber(c.number) === normNumber(number) && has(c, words) && (!total || c.set.official === total)) : [];
  // Un número pegado puede ser parte del nombre («Porygon2»).
  if (!list.length) list = all.filter((c) => has(c, fold(q).split(' ')));
  if (!list.length && words.length) list = all.filter((c) => has(c, words));
  const f = fold(name);
  const exact = (c) => (fold(c.name) === f || fold(c.en) === f ? 0 : 1);
  return list.map((c) => ({ c, price: marketOf(prices, c)?.trend ?? 0 })).sort((a, b) => exact(a.c) - exact(b.c) || b.price - a.price).slice(0, 80).map(({ c, price }) => ({ ...c, lang, price: price || null }));
}
/** Cartas que encajan con lo que la IA ha leído en la foto. */
export async function candidates(id) {
  const lang = LANGS[id.idioma] ? id.idioma : 'en';
  const { cards } = await catalog(lang);
  const number = normNumber(id.numero), total = Number(String(id.total || '').replace(/\D/g, '')) || 0;
  const names = [fold(id.nombre), fold(id.nombre_ingles)].filter(Boolean);
  const named = [...cards.values()].filter((c) => names.some((n) => c.text.includes(n)));
  const byNumber = named.filter((c) => number && normNumber(c.number) === number);
  const exact = byNumber.filter((c) => total && c.set.official === total);
  // Con número y total impresos basta: el nombre puede venir mal leído.
  const loose = !named.length && number && total ? [...cards.values()].filter((c) => normNumber(c.number) === number && c.set.official === total) : [];
  return (exact.length ? exact : byNumber.length ? byNumber : loose.length ? loose : named).slice(0, 12).map((c) => ({ ...c, lang }));
}
export const listSets = async (lang) => [...(await catalog(lang)).sets.values()].reverse();

// ---------- Precios ----------
const pos = (v) => (v > 0 ? v : null);
const block = (p, i) => ({ low: pos(p[i]), trend: pos(p[i + 1]), avg1: pos(p[i + 2]), avg7: pos(p[i + 3]), avg30: pos(p[i + 4]) });
const some = (b) => (b && (b.trend || b.low || b.avg30) ? b : null);
/** Cardmarket da dos bloques por carta: normal y brillo. Si la carta solo existe en brillo se usa el segundo. */
function marketOf(prices, c, cm = c.cm) {
  const p = prices.p[cm]; if (!p) return null;
  const n = block(p, 0), f = p.length > 5 ? block(p, 5) : null;
  const holo = Boolean(f) && (!n.trend || (c.flags === 2 && f.trend && !n.avg30));
  const main = some(holo ? f : n);
  return main && { ...main, holo, reverse: !holo && c.flags & 4 ? some(f) : null };
}

const FIRST = '2026-12-28'; // primer día con foto de precios
/** Un punto por día (45 días) y por semana lo anterior. Un día sin fichero se salta. */
async function history(id, holo) {
  const days = []; const now = Date.now();
  for (let t = +new Date(`${FIRST}T12:00:00Z`), i = 0; t <= now + 43200000; t += 86400000, i++) if (now - t < 45 * 86400000 || i % 7 === 0) days.push(new Date(t).toISOString().slice(0, 10));
  const got = await Promise.all(days.map((d) => json(`h/${d}-${id % 4}`).catch(() => null)));
  return got.flatMap((f, i) => { const v = f?.[id]; const price = Array.isArray(v) ? v[holo ? 1 : 0] : v; return price > 0 ? [{ at: `${days[i]}T03:00:00`, price }] : []; });
}

const cardmarketUrl = (id) => `https://www.cardmarket.com/es/Pokemon/Products?idProduct=${id}`;
const cardmarketSearch = (q) => `https://www.cardmarket.com/es/Pokemon/Products/Search?searchString=${encodeURIComponent(q)}`;
const EBAY_LANG = { ja: 'japanese', ko: 'korean', 'zh-tw': 'chinese', 'zh-cn': 'chinese', de: 'deutsch', fr: 'français', it: 'italiano', es: 'español' };
/** Búsqueda de eBay España, compra directa, de más barato a más caro. */
const ebayUrl = (q) => `https://www.ebay.es/sch/i.html?${new URLSearchParams({ _nkw: q, LH_BIN: '1', _sop: '15' })}`;

export async function getItem(key, version = 0) {
  const { kind, lang, ref, grade } = parseKey(key);
  const prices = await json('precios');
  if (kind === 'sealed') {
    const p = (await json('sellado')).find((x) => x[0] === ref);
    if (!p) throw new UserError('Este producto ya no está en el catálogo', 404);
    const c = { cm: ref, flags: 1 }; const m = marketOf(prices, c);
    return { key, kind, lang, grade: null, name: p[1], en: p[1], type: p[2], cm: m, at: prices.at, id: ref, other: [], cardmarketUrl: cardmarketUrl(ref), ebayUrl: ebayUrl(`pokemon ${p[1]}`), history: await history(ref, m?.holo) };
  }
  const c = (await catalog(lang)).cards.get(ref);
  if (!c) throw new UserError('Esta carta no existe en ese idioma', 404);
  const id = version && c.other.some((o) => o[1] === version) ? version : c.cm;
  const m = marketOf(prices, c, id); const en = c.en || c.name;
  const q = [en, c.set.official ? `${c.number}/${c.set.official}` : c.number, grade === 'RAW' ? '' : grade.replace('PSA', 'PSA '), EBAY_LANG[lang] || ''].filter(Boolean).join(' ');
  return {
    key, kind, lang, grade, name: c.name, en, number: c.number, official: c.set.official, setId: c.set.id, setName: c.set.name, rarity: c.rarity, translated: c.translated,
    cm: m, at: prices.at, id, main: c.cm, other: c.other, cardmarketUrl: id ? cardmarketUrl(id) : cardmarketSearch(en), ebayUrl: ebayUrl(q), history: id ? await history(id, m?.holo) : [],
  };
}

// ---------- Producto sellado ----------
const SYNONYMS = [
  [/\b(etb|caja (de )?(entrenador|élite|elite)( élite| elite)?)\b/gi, 'elite trainer box'], [/\b(upc|ultra ?premium|ultrapremium)\b/gi, 'ultra premium'],
  [/\b(sobres?)\b/gi, 'booster'], [/\b(latas?)\b/gi, 'tin'], [/\b(colecci[oó]n)\b/gi, 'collection'], [/\bcajas?\b/gi, 'box'],
];
const plain = (s) => fold(s).replace(/[^a-z0-9]+/g, ' ').trim();
export async function searchSealed(q, type) {
  const [list, prices] = await Promise.all([json('sellado'), json('precios')]);
  let text = q || ''; for (const [re, to] of SYNONYMS) text = text.replace(re, to);
  const words = plain(text).split(' ').filter(Boolean);
  return list.map((p) => ({ id: p[0], name: p[1], type: p[2], added: p[3], text: plain(p[1]) }))
    .filter((p) => (!type || p.type === type) && words.every((w) => p.text.includes(w)))
    .sort((a, b) => (words.length ? a.text.split(' ').length - b.text.split(' ').length : 0) || b.added.localeCompare(a.added) || b.id - a.id)
    .slice(0, 80).map((p) => { const m = marketOf(prices, { cm: p.id, flags: 1 }); return { ...p, price: m?.low ?? m?.trend ?? null }; });
}
export const pricesDate = async () => (await json('precios')).at;

// ---------- Lo que guarda la persona ----------
const use = (name) => Promise.resolve(globalThis.claude?.use?.(name) ?? null).catch(() => null);
const caps = {}; const cap = (name) => (caps[name] ??= use(name));
/** La base de datos solo admite ciertos caracteres en los identificadores. */
export const safe = (s) => String(s).replace(/[^\w\-.:@+]/g, (c) => `~${c.codePointAt(0).toString(16)}`);
const DB_ERR = { quota_exceeded: 'No queda espacio para guardar más. Borra algo antes.', resource_exhausted: 'Vas muy rápido. Espera unos segundos.' };
const needDb = async () => {
  const db = await cap('db');
  if (!db) throw new Error('Para guardar cosas, abre la app desde Claude con tu cuenta.');
  return db;
};
const run = (p) => p.catch((e) => { throw new Error(DB_ERR[e?.code] || 'No se ha podido conectar con tus datos. Vuelve a intentarlo.'); });

export const saved = {
  /** Lista de una colección. Sin sesión devuelve una lista vacía: consultar precios no exige guardar nada. */
  async list(coll) { const db = await cap('db'); if (!db) return []; return (await run(db.collection(coll).get())).docs.map((d) => ({ id: d.id, ...d.data() })); },
  async get(coll, id) { const db = await cap('db'); if (!db) return null; const s = await run(db.doc(`${coll}/${safe(id)}`).get()); return s.exists ? { id: s.id, ...s.data() } : null; },
  async set(coll, id, data) { await run((await needDb()).doc(`${coll}/${safe(id)}`).set(JSON.parse(JSON.stringify(data)))); },
  async del(coll, id) { await run((await needDb()).doc(`${coll}/${safe(id)}`).delete()); },
};
export const photoUrl = (id) => (id ? `/_blob/${id}` : null);
export async function uploadPhoto(blob) {
  const a = await cap('assets');
  if (!a) throw new Error('Para guardar fotos, abre la app desde Claude con tu cuenta.');
  try { return (await a.upload(blob)).id; } catch (e) { throw new Error(e?.message ? `No se ha podido guardar la foto: ${e.message}` : 'No se ha podido guardar la foto'); }
}
export const deletePhoto = async (id) => { const a = await cap('assets'); if (a && id) await a.delete(id).catch(() => {}); };
export const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
