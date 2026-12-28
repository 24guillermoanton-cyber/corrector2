// Lee precio y stock de la página de un producto en cualquier tienda, a partir de los datos
// estructurados que las tiendas publican para Google (schema.org), Shopify o WooCommerce.
import { fetchPage } from './safe-fetch.js';

const IN = /(InStock|InStoreOnly|LimitedAvailability|OnlineOnly|PreOrder|PreSale)$/i;
const OUT = /(OutOfStock|SoldOut|Discontinued|BackOrder)$/i;
const stockOf = (v) => { const s = String(v || '').replace(/[\s_-]/g, ''); return OUT.test(s) ? 'out' : IN.test(s) ? 'in' : null; };

export function parsePrice(v) {
  if (typeof v === 'number') return v > 0 ? v : null;
  let s = String(v ?? '').replace(/[^\d.,]/g, '');
  if (!s) return null;
  const dec = Math.max(s.lastIndexOf(','), s.lastIndexOf('.'));
  if (dec >= 0 && s.length - dec - 1 <= 2) s = `${s.slice(0, dec).replace(/[.,]/g, '')}.${s.slice(dec + 1)}`;
  else s = s.replace(/[.,]/g, '');
  const n = Number(s);
  return n > 0 ? n : null;
}
const decode = (s) => String(s || '').replace(/&(#x?[0-9a-f]+|amp|quot|apos|lt|gt|nbsp|euro);/gi, (m, e) => {
  const named = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ', euro: '€' }[e.toLowerCase()];
  if (named) return named;
  const code = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
  return code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m;
}).trim();

function* walk(node) {
  if (Array.isArray(node)) { for (const n of node) yield* walk(n); return; }
  if (node && typeof node === 'object') { yield node; for (const v of Object.values(node)) if (v && typeof v === 'object') yield* walk(v); }
}
const isType = (n, t) => [].concat(n['@type'] || []).some((x) => String(x).endsWith(t));

function fromJsonLd(html) {
  for (const m of html.matchAll(/<script[^>]+type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi)) {
    let data;
    try { data = JSON.parse(m[1].replace(/^\s*<!\[CDATA\[|\]\]>\s*$/g, '').replace(/[\u0000-\u001f]+/g, ' ')); } catch { continue; }
    // El primer Product/ProductGroup de la página es el principal; los relacionados vienen después.
    for (const node of walk(data)) {
      if (!isType(node, 'Product') && !isType(node, 'ProductGroup')) continue;
      const offers = [...walk([node.offers, isType(node, 'ProductGroup') ? node.hasVariant : null])]
        .filter((o) => o.availability || o.price || o.lowPrice || o.priceSpecification);
      if (!offers.length) continue;
      const stocks = offers.map((o) => stockOf(o.availability)).filter(Boolean);
      const live = offers.filter((o) => stockOf(o.availability) === 'in');
      const priced = (live.length ? live : offers)
        .map((o) => ({ price: parsePrice(o.price ?? o.lowPrice ?? [].concat(o.priceSpecification || [])[0]?.price), currency: o.priceCurrency || [].concat(o.priceSpecification || [])[0]?.priceCurrency }))
        .filter((o) => o.price).sort((a, b) => a.price - b.price)[0];
      return { title: decode(node.name), stock: stocks.includes('in') ? 'in' : stocks.length ? 'out' : 'unknown', price: priced?.price ?? null, currency: priced?.currency || null };
    }
  }
  return null;
}

const meta = (html, name) => {
  for (const [tag] of html.matchAll(/<(?:meta|link|span|div|data)\b[^>]*>/gi)) {
    if (new RegExp(`(?:property|name|itemprop)\\s*=\\s*["']${name}["']`, 'i').test(tag)) {
      const v = tag.match(/(?:content|href|value)\s*=\s*["']([^"']*)["']/i)?.[1];
      if (v) return decode(v);
    }
  }
  return null;
};

export function parseStore(html) {
  const ld = fromJsonLd(html);
  const title = ld?.title || meta(html, 'og:title') || decode(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]) || null;
  let stock = ld?.stock ?? 'unknown';
  if (stock === 'unknown') stock = stockOf(meta(html, 'availability')) || stockOf(meta(html, 'product:availability') || meta(html, 'og:availability')) || 'unknown';
  if (stock === 'unknown') { // WooCommerce
    const cls = html.match(/<p[^>]+class\s*=\s*["'][^"']*\bstock\b[^"']*["']/i)?.[0] || '';
    if (/out-of-stock/.test(cls)) stock = 'out'; else if (/in-stock|available-on-backorder/.test(cls)) stock = 'in';
  }
  return {
    title: title?.slice(0, 200) || null, stock,
    price: ld?.price ?? parsePrice(meta(html, 'product:price:amount') || meta(html, 'og:price:amount') || meta(html, 'price')),
    currency: ld?.currency || meta(html, 'product:price:currency') || meta(html, 'og:price:currency') || meta(html, 'priceCurrency') || null,
  };
}

export async function checkStore(url, fetcher = fetchPage) {
  const res = await fetcher(url);
  if ([401, 403, 429, 503].includes(res.status)) throw new Error('La tienda bloquea las consultas automáticas');
  if (res.status === 404 || res.status === 410) throw new Error('La página del producto ya no existe');
  if (res.status !== 200) throw new Error(`La tienda respondió ${res.status}`);
  const out = parseStore(res.text);
  if (out.stock === 'unknown' && !out.price) throw new Error('Esta página no publica su precio ni su stock de forma legible');
  return out;
}

export const storeName = (url) => new URL(url).hostname.replace(/^www\./, '');
