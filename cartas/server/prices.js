// Reúne todas las fuentes de un artículo en una sola ficha: mejor precio, sitios, stock e historial.
import * as tcgdex from './tcgdex.js';
import * as cardmarket from './cardmarket.js';
import * as ebay from './ebay.js';
import * as ppt from './ppt.js';
import { UserError, parseKey } from './items.js';

const HISTORY_GAP_MS = 6 * 3600_000;

export async function getItem(db, key, { ttl = 5 * 60_000 } = {}) {
  const item = parseKey(key);
  const sources = [];
  const base = item.kind === 'card' ? await loadCard(item, sources) : await loadSealed(item, sources);

  let offers = [];
  let ebayOk = false;
  if (!ebay.enabled()) sources.push({ name: 'eBay', ok: false, note: 'Falta la clave de eBay' });
  else {
    try {
      offers = await (item.kind === 'card' ? ebay.cardOffers : ebay.sealedOffers)(item, base.query, ttl);
      ebayOk = true;
      sources.push({ name: 'eBay', ok: true, note: 'En directo' });
    } catch (e) { sources.push({ name: 'eBay', ok: false, note: e.message }); }
  }

  let sales = null;
  if (item.kind === 'card' && ppt.enabled()) {
    try {
      sales = await ppt.sales(db, base.market.tcgplayer?.variants.find((v) => v.productId)?.productId, item.grade);
      sources.push(sales ? { name: 'PokemonPriceTracker', ok: true, note: 'Ventas cerradas' } : { name: 'PokemonPriceTracker', ok: false, note: 'Sin ventas de esta carta' });
    } catch (e) { sources.push({ name: 'PokemonPriceTracker', ok: false, note: e.message }); }
  }

  const links = await db.query('SELECT * FROM store_links WHERE item_key=$1 ORDER BY id', [key]);
  const all = [...offers, ...links.filter((l) => l.stock === 'in' && l.price && l.currency === 'EUR').map(storeOffer)];
  const cm = base.market.cardmarket;
  // El precio mínimo de Cardmarket mezcla idiomas y estados: solo vale para carta suelta o sellado, y siempre con aviso.
  if (cm?.low && item.grade !== 'RAW' && item.kind === 'card') { /* no aplica a cartas gradeadas */ }
  else if (cm?.low && (!cm.trend || cm.low >= cm.trend * 0.4)) {
    all.push({
      source: 'Cardmarket', title: 'Precio mínimo publicado hoy', url: base.cardmarketUrl, price: cm.low, shipping: null, total: cm.low,
      currency: 'EUR', doubts: item.kind === 'card' ? ['idioma', 'estado'] : ['idioma'],
    });
  }
  all.sort((a, b) => a.total - b.total);
  const { best, cheaperDoubt } = pickBest(all);

  const view = {
    key, kind: item.kind, lang: item.lang, grade: item.grade, ...base.info,
    best, cheaperDoubt, sites: bySite(all), offers: offers.slice(0, 25), offerCount: offers.length,
    market: item.kind === 'card' && item.grade !== 'RAW' ? { rawReference: cm?.trend ?? null } : base.market,
    sales, cardmarketUrl: base.cardmarketUrl, stores: links.map(publicLink),
    // null = no se sabe (ninguna fuente de stock ha respondido)
    inStock: ebayOk || links.some((l) => l.stock !== 'unknown') ? offers.length > 0 || links.some((l) => l.stock === 'in') : null,
    sources, updatedAt: new Date().toISOString(),
  };
  if (best && !best.doubts?.length) await record(db, key, 'mejor', best.total);
  if (item.kind === 'card' && view.market.cardmarket?.trend) await record(db, key, 'mercado', view.market.cardmarket.trend);
  return view;
}

async function loadCard(item, sources) {
  const card = await tcgdex.getCard(item.lang, item.ref);
  if (!card) throw new UserError('No se encuentra esa carta en ese idioma', 404);
  const en = await tcgdex.englishName(item.lang, card).catch(() => null);
  const enSet = item.lang === 'en' ? null : await tcgdex.getCard('en', item.ref, 24 * 3600_000).catch(() => null);
  const market = tcgdex.readPricing(card);
  const cm = market.cardmarket;
  sources.push(cm ? { name: 'Cardmarket', ok: true, note: 'Precios diarios', at: cm.updated } : { name: 'Cardmarket', ok: false, note: 'Sin datos de esta carta' });
  if (market.tcgplayer) sources.push({ name: 'TCGplayer', ok: true, note: 'Mercado de EE. UU.', at: market.tcgplayer.updated });
  const image = card.image || enSet?.image;
  const label = en || card.name;
  return {
    info: {
      ref: item.ref, name: card.name, englishName: en, number: card.localId, setId: card.set?.id, setName: card.set?.name, setTotal: card.set?.cardCount?.official ?? null,
      rarity: card.rarity || null, image: image ? `${image}/high.webp` : null,
    },
    query: {
      name: card.name, englishName: en, number: card.localId, total: card.set?.cardCount?.official,
      setNames: [card.set?.name, enSet?.set?.name].filter(Boolean), reference: cm?.trend ?? cm?.avg30 ?? null,
    },
    market,
    cardmarketUrl: cm?.idProduct ? cardmarket.productUrl(cm.idProduct) : cardmarket.searchUrl(`${label} ${card.localId}`),
  };
}

async function loadSealed(item, sources) {
  const p = await cardmarket.getSealed(item.ref);
  if (!p) throw new UserError('No se encuentra ese producto', 404);
  const cm = p.cardmarket && (p.cardmarket.low || p.cardmarket.trend) ? p.cardmarket : null;
  sources.push(cm ? { name: 'Cardmarket', ok: true, note: 'Precios diarios', at: cm.updated } : { name: 'Cardmarket', ok: false, note: 'Sin precio publicado' });
  return {
    info: { ref: item.ref, name: p.name, type: p.type, category: p.category, image: null },
    query: { name: p.name, type: p.type, reference: cm?.trend ?? cm?.avg30 ?? null },
    market: { cardmarket: cm, tcgplayer: null }, cardmarketUrl: cardmarket.productUrl(item.ref),
  };
}

/** El mejor precio es el más barato que cumple todo lo pedido; lo dudoso se enseña aparte. */
export function pickBest(sorted) {
  const sure = sorted.find((o) => !o.doubts?.length);
  const best = sure || sorted[0] || null;
  return { best, cheaperDoubt: sure && sorted[0] !== sure ? sorted[0] : null };
}

function bySite(sorted) {
  const seen = new Map();
  for (const o of sorted) {
    const cur = seen.get(o.source);
    if (!cur) seen.set(o.source, o);
    else if (cur.doubts?.length && !o.doubts?.length) seen.set(o.source, o);
  }
  return [...seen.values()].sort((a, b) => a.total - b.total);
}

const storeOffer = (l) => ({ source: l.store, title: l.title, url: l.url, price: Number(l.price), shipping: null, total: Number(l.price), currency: 'EUR', doubts: [] });
export const publicLink = (l) => ({
  id: l.id, itemKey: l.item_key, url: l.url, title: l.title, store: l.store, stock: l.stock, error: l.error,
  price: l.price == null ? null : Number(l.price), currency: l.currency, checkedAt: l.checked_at,
});

/** Guarda un punto si el precio cambia, o cada 6 horas si no cambia. */
export async function record(db, key, source, price) {
  const [last] = await db.query('SELECT price, at FROM price_points WHERE item_key=$1 AND source=$2 ORDER BY at DESC, id DESC LIMIT 1', [key, source]);
  if (last && Number(last.price) === price && Date.now() - new Date(last.at) < HISTORY_GAP_MS) return;
  await db.query('INSERT INTO price_points(item_key, source, price) VALUES($1,$2,$3)', [key, source, price]);
}

export async function history(db, key, days = 365) {
  const item = parseKey(key);
  const rows = await db.query(
    `SELECT source, price, at FROM price_points WHERE item_key=$1 AND at > now() - ($2 || ' days')::interval ORDER BY at, id`, [key, String(days)]);
  const out = { mejor: [], mercado: [] };
  for (const r of rows) out[r.source]?.push({ at: new Date(r.at).toISOString(), price: Number(r.price) });
  if (item.kind === 'sealed') {
    const daily = await db.query(
      `SELECT day::text AS day, prices->>$1 AS price FROM sealed_daily WHERE prices ? $1 AND day > now() - ($2 || ' days')::interval ORDER BY day`, [String(item.ref), String(days)]);
    out.mercado = daily.map((r) => ({ at: `${r.day}T00:00:00.000Z`, price: Number(r.price) }));
  }
  for (const k of Object.keys(out)) out[k] = thin(out[k], 400);
  return out;
}
function thin(list, max) {
  if (list.length <= max) return list;
  const step = (list.length - 1) / (max - 1);
  return Array.from({ length: max }, (_, i) => list[Math.round(i * step)]);
}
