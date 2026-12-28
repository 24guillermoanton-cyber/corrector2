// Catálogo de cartas en todos los idiomas y precios de Cardmarket/TCGplayer: api.tcgdex.net (gratis, sin clave).
import { Cache, getJson } from './http.js';

const API = 'https://api.tcgdex.net/v2';
const HOUR = 3600_000;
const cache = new Cache(1500);
const enc = encodeURIComponent;

const load = (path, ttl) => cache.get(path, ttl, async () => {
  try { return await getJson(API + path); } catch (e) {
    if (e.status === 404) return null;
    throw e;
  }
});

/** "charizard 199/165" → { name: "charizard", number: "199" } */
export function splitQuery(q) {
  const m = q.trim().match(/^(.*?)(?:\s*#?\s*([A-Za-z]{0,5}\d{1,4}[a-z]?)(?:\s*\/\s*[A-Za-z]{0,5}\d{1,4})?)?$/);
  if (!m || !m[2]) return { name: q.trim(), number: null };
  return { name: m[1].trim(), number: m[2] };
}
export const normNumber = (n) => String(n ?? '').toLowerCase().replace(/^([a-z]*)0+(?=\d)/, '$1');

const brief = (lang) => (c) => ({ id: c.id, number: c.localId, name: c.name, image: c.image ? `${c.image}/low.webp` : null, lang });

export async function searchCards(lang, q) {
  let { name, number } = splitQuery(q);
  // Un número pegado al nombre puede ser parte del nombre ("Porygon2"): si no hay nombre, se busca solo por número.
  const params = new URLSearchParams();
  if (name) params.set('name', name);
  if (!name && number) params.set('localId', number);
  let list = (await load(`/${lang}/cards?${params}`, HOUR)) || [];
  if (name && number) {
    const exact = list.filter((c) => normNumber(c.localId) === normNumber(number));
    if (exact.length) list = exact;
    else {
      const literal = (await load(`/${lang}/cards?${new URLSearchParams({ name: q.trim() })}`, HOUR)) || [];
      if (literal.length) list = literal;
    }
  }
  // Las más nuevas suelen ir al final del catálogo.
  return list.slice().reverse().slice(0, 90).map(brief(lang));
}

export const getCard = (lang, id, ttl = 5 * 60_000) => load(`/${lang}/cards/${enc(id)}`, ttl);

/** Nombre en inglés: es el que usan casi todos los anuncios, sea cual sea el idioma de la carta. */
export async function englishName(lang, card) {
  if (lang === 'en') return card.name;
  const same = await getCard('en', card.id, 24 * HOUR).catch(() => null);
  if (same?.name) return same.name;
  const dex = card.dexId?.[0];
  if (!dex) return null;
  const all = (await load(`/en/cards?dexId=eq:${dex}`, 24 * HOUR).catch(() => null)) || [];
  const names = all.map((c) => c.name).filter(Boolean).sort((a, b) => a.length - b.length);
  if (!names[0]) return null;
  const suffix = card.name.match(/\b(ex|EX|GX|VMAX|VSTAR|V)\b\s*$/i)?.[1];
  return suffix ? `${names[0]} ${suffix}` : names[0];
}

export async function listSets(lang) {
  const sets = (await load(`/${lang}/sets`, HOUR)) || [];
  return sets.slice().reverse().map((s) => ({
    id: s.id, name: s.name, logo: s.logo ? `${s.logo}.webp` : null, total: s.cardCount?.total ?? 0, official: s.cardCount?.official ?? 0,
  }));
}

export async function getSet(lang, id) {
  const s = await load(`/${lang}/sets/${enc(id)}`, HOUR);
  if (!s) return null;
  return { id: s.id, name: s.name, releaseDate: s.releaseDate, official: s.cardCount?.official ?? 0, cards: (s.cards || []).map(brief(lang)) };
}

const num = (v) => (typeof v === 'number' && v > 0 ? v : null);

/** Normaliza el bloque `pricing` de TCGdex. Si la carta solo existe en holo, usa las cifras holo. */
export function readPricing(card) {
  const cm = card?.pricing?.cardmarket;
  const tp = card?.pricing?.tcgplayer;
  let cardmarket = null;
  if (cm) {
    const v = card.variants || {};
    const holo = !num(cm.trend) || (v.holo && !v.normal && num(cm['trend-holo']) && !num(cm.avg30));
    const pick = (k) => num(cm[holo ? `${k}-holo` : k]) ?? num(cm[k]);
    cardmarket = {
      currency: cm.unit || 'EUR', updated: cm.updated || null, idProduct: cm.idProduct ?? null,
      low: pick('low'), trend: pick('trend'), avg: pick('avg'), avg1: pick('avg1'), avg7: pick('avg7'), avg30: pick('avg30'),
    };
    if (!cardmarket.trend && !cardmarket.avg30 && !cardmarket.low) cardmarket = null;
  }
  let tcgplayer = null;
  if (tp) {
    const variants = Object.entries(tp).filter(([, x]) => x && typeof x === 'object' && num(x.marketPrice))
      .map(([name, x]) => ({ name, market: x.marketPrice, low: num(x.lowPrice), productId: x.productId ?? null }));
    if (variants.length) tcgplayer = { currency: tp.unit || 'USD', updated: tp.updated || null, variants };
  }
  return { cardmarket, tcgplayer };
}
