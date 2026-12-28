// Opcional: ventas reales ya cerradas por nota PSA e historial largo (pokemonpricetracker.com, en dólares).
// Se consulta por el identificador de TCGplayer que da TCGdex, así que no puede confundir una carta con otra.
import { config } from './config.js';
import { getJson } from './http.js';

const TTL = 12 * 3600_000; // la fuente actualiza una vez al día y cada consulta gasta créditos
export const enabled = () => Boolean(config.pptKey);

export async function sales(db, productId, grade) {
  if (!enabled() || !productId) return null;
  const key = `ppt:${productId}`;
  const saved = await db.getKv(key);
  let data = saved?.data;
  if (!data || Date.now() - saved.at > TTL) {
    try {
      const params = new URLSearchParams({ tcgPlayerId: String(productId), includeBoth: 'true', days: '180', limit: '1' });
      const j = await getJson(`https://www.pokemonpricetracker.com/api/v2/cards?${params}`, { headers: { authorization: `Bearer ${config.pptKey}` } });
      data = compact(Array.isArray(j.data) ? j.data[0] : j.data ?? j);
      await db.setKv(key, { at: Date.now(), data });
    } catch (e) { if (!data) throw e; }
  }
  return data?.[grade] || null;
}

const num = (v) => (Number(v) > 0 ? Number(v) : null);
/** Se queda solo con lo que se enseña: { RAW: {...}, PSA10: {...}, ... } */
export function compact(card) {
  const out = {};
  if (!card) return out;
  const byVariant = Object.values(card.priceHistory?.variants || {}).map((v) => v?.['Near Mint']).find((v) => v?.history?.length);
  const raw = (byVariant || card.priceHistory?.conditions?.['Near Mint'])?.history || [];
  if (num(card.prices?.market) || raw.length) {
    out.RAW = { currency: 'USD', price: num(card.prices?.market), count: null, series: points(raw.map((p) => [p.date, p.market])) };
  }
  for (const [k, g] of Object.entries(card.ebay?.salesByGrade || {})) {
    const n = k.match(/^psa(\d+)$/)?.[1];
    if (!n || !g?.count) continue;
    out[`PSA${n}`] = {
      currency: 'USD', price: num(g.smartMarketPrice?.price) ?? num(g.medianPrice) ?? num(g.averagePrice), count: g.count, median: num(g.medianPrice),
      last7: num(g.marketPrice7Day), trend: g.marketTrend || null, confidence: g.smartMarketPrice?.confidence || null,
      series: points(Object.entries(card.ebay.priceHistory?.[k] || {}).map(([d, p]) => [d, p.average])),
    };
  }
  return out;
}
const points = (rows) => rows.filter(([d, p]) => d && num(p)).map(([d, p]) => ({ at: new Date(d).toISOString(), price: num(p) })).sort((a, b) => a.at.localeCompare(b.at));
