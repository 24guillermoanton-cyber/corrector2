// Ofertas en vivo: eBay Browse API (cuenta de desarrollador gratuita, 5.000 llamadas al día).
import { config } from './config.js';
import { Cache, getJson, SourceError } from './http.js';
import { matchCard, matchSealed, normalizeForQuery } from './match.js';

const HOST = 'https://api.ebay.com';
const CARDS = '183454'; // cartas sueltas de juegos coleccionables
const CCG = '2536';     // juegos de cartas coleccionables (todo)
const cache = new Cache(400);
let token = { value: '', until: 0 };
let usage = { day: '', calls: 0 };

export const enabled = () => Boolean(config.ebayId && config.ebaySecret);

const today = () => new Date().toISOString().slice(0, 10);
export function callsLeft() {
  return config.ebayDailyLimit - (usage.day === today() ? usage.calls : 0);
}
export async function loadUsage(db) { usage = (await db.getKv('ebay_usage')) || usage; }
export const saveUsage = (db) => db.setKv('ebay_usage', usage);

async function getToken() {
  if (Date.now() < token.until) return token.value;
  const j = await getJson(`${HOST}/identity/v1/oauth2/token`, {
    method: 'POST',
    headers: {
      authorization: `Basic ${Buffer.from(`${config.ebayId}:${config.ebaySecret}`).toString('base64')}`,
      'content-type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({ grant_type: 'client_credentials', scope: 'https://api.ebay.com/oauth/api_scope' }),
  });
  token = { value: j.access_token, until: Date.now() + (j.expires_in - 300) * 1000 };
  return token.value;
}

async function search({ q, category, filters }) {
  if (callsLeft() <= 0) throw new SourceError('Se ha agotado el límite diario de consultas a eBay', 429);
  const params = new URLSearchParams({ q, category_ids: category, limit: '200', sort: 'price', filter: filters.join(',') });
  const auth = await getToken();
  if (usage.day !== today()) usage = { day: today(), calls: 0 };
  usage.calls++;
  const j = await getJson(`${HOST}/buy/browse/v1/item_summary/search?${params}`, {
    headers: {
      authorization: `Bearer ${auth}`,
      'x-ebay-c-marketplace-id': config.ebayMarketplace,
      'x-ebay-c-enduserctx': `contextualLocation=${encodeURIComponent(`country=${config.country},zip=${config.postalCode}`)}`,
    },
  });
  return (j.itemSummaries || []).map(toOffer).filter(Boolean);
}

export function toOffer(it) {
  const price = Number(it.price?.value);
  if (!(price > 0) || it.price.currency !== 'EUR') return null;
  const ship = it.shippingOptions?.map((o) => o.shippingCost).find((c) => c && c.currency === 'EUR');
  const shipping = ship ? Number(ship.value) : null;
  return {
    source: 'eBay', title: it.title, url: it.itemWebUrl, image: it.thumbnailImages?.[0]?.imageUrl || it.image?.imageUrl || null,
    price, shipping, total: Math.round((price + (shipping || 0)) * 100) / 100, currency: 'EUR',
    condition: it.condition || null, conditionId: it.conditionId || null,
    seller: it.seller?.username || null, feedback: Number(it.seller?.feedbackPercentage) || null, country: it.itemLocation?.country || null,
  };
}

const base = () => ['buyingOptions:{FIXED_PRICE}', `deliveryCountry:${config.country}`];
const LANG_HINT = { ja: 'japanese', ko: 'korean', 'zh-tw': 'chinese', 'zh-cn': 'chinese', th: 'thai', id: 'indonesian' };

/** `reference` = valor de mercado conocido; por debajo del 40 % casi todo son falsificaciones o errores. */
export function cardOffers(item, info, ttl) {
  return cache.get(`${item.key}`, ttl, async () => {
    const digits = String(info.number).match(/^([A-Za-z]*)0*(\d+)([A-Za-z]*)$/);
    const variants = digits ? [...new Set([info.number, `${digits[1]}${digits[2]}${digits[3]}`, `${digits[1]}${digits[2].padStart(3, '0')}${digits[3]}`])] : [info.number];
    const q = [
      normalizeForQuery(info.englishName || info.name),
      variants.length > 1 ? `(${variants.join(',')})` : variants[0],
      LANG_HINT[item.lang], item.grade === 'RAW' ? null : `PSA ${item.grade.slice(3)}`,
    ].filter(Boolean).join(' ');
    const filters = [...base(), `conditionIds:{${item.grade === 'RAW' ? 4000 : 2750}}`];
    if (item.grade === 'RAW' && info.reference) filters.push(`price:[${(info.reference * 0.4).toFixed(2)}]`, 'priceCurrency:EUR');
    const all = await search({ q, category: CARDS, filters });
    return keep(all, (o) => matchCard(o.title, {
      names: [info.englishName, info.name].filter(Boolean), number: info.number, total: info.total, setNames: info.setNames,
      grade: item.grade, lang: item.lang, conditionId: o.conditionId,
    }));
  });
}

export function sealedOffers(item, info, ttl) {
  return cache.get(`${item.key}`, ttl, async () => {
    const filters = [...base(), 'conditions:{NEW}'];
    if (info.reference) filters.push(`price:[${(info.reference * 0.4).toFixed(2)}]`, 'priceCurrency:EUR');
    const all = await search({ q: `pokemon ${normalizeForQuery(info.name)}${LANG_HINT[item.lang] ? ` ${LANG_HINT[item.lang]}` : ''}`, category: CCG, filters });
    return keep(all, (o) => matchSealed(o.title, { name: info.name, type: info.type, lang: item.lang }));
  });
}

function keep(offers, test) {
  const out = [];
  for (const o of offers) {
    const m = test(o);
    if (m.ok) out.push({ ...o, doubts: m.doubts });
  }
  out.sort((a, b) => a.total - b.total);
  return dropOutliers(out);
}

/** Con 5 o más anuncios, uno que cuesta menos del 35 % de la mediana no es fiable. */
export function dropOutliers(offers) {
  if (offers.length < 5) return offers;
  const median = offers[Math.floor(offers.length / 2)].total;
  return offers.filter((o) => o.total >= median * 0.35);
}
