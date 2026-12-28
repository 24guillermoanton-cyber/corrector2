// Cada 5 minutos: revisa tiendas y artículos seguidos, guarda precios y avisa de restock o de precio objetivo.
import * as cardmarket from './cardmarket.js';
import { config } from './config.js';
import * as ebay from './ebay.js';
import { LANGS, parseKey } from './items.js';
import { getItem } from './prices.js';
import { notify } from './push.js';
import { checkStore } from './stores.js';

const eur = (n) => new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(n);

export async function refreshLink(db, link, { check = checkStore, push = notify } = {}) {
  let r;
  try { r = await check(link.url); } catch (e) {
    // Un fallo de lectura no cambia lo último que se sabía del stock: así no hay avisos falsos.
    await db.query(`UPDATE store_links SET stock='unknown', error=$2, checked_at=now() WHERE id=$1`, [link.id, e.message.slice(0, 200)]);
    return;
  }
  await db.query(
    `UPDATE store_links SET title=COALESCE($2,title), stock=$3, known_stock=CASE WHEN $3='unknown' THEN known_stock ELSE $3 END,
     price=$4, currency=$5, error=NULL, checked_at=now() WHERE id=$1`, [link.id, r.title, r.stock, r.price, r.currency]);
  if (r.stock === 'in' && link.known_stock === 'out') {
    await push(db, {
      title: `Restock en ${link.store}`, body: `${r.title || link.title || 'Producto'}${r.price ? ` · ${r.price} ${r.currency || ''}` : ''}`, url: link.url,
    });
  }
}

/** Con muchos artículos seguidos se espacia eBay para no agotar las llamadas del día. */
export const watchInterval = (count) => Math.max(config.refreshMs, Math.ceil((count * 86400_000) / (config.ebayDailyLimit * 0.8)));

export async function refreshWatch(db, w, { load = getItem, push = notify } = {}) {
  const view = await load(db, w.item_key, { ttl: 60_000 });
  const sure = view.best && !view.best.doubts?.length ? view.best : null;
  const item = parseKey(w.item_key);
  const label = `${w.name} · ${LANGS[item.lang]}${item.grade ? ` · ${item.grade.replace('PSA', 'PSA ').replace('RAW', 'sin gradear')}` : ''}`;
  const page = `/#/item/${encodeURIComponent(w.item_key)}`;
  const target = w.target_price == null ? null : Number(w.target_price);
  const before = w.last_price == null ? null : Number(w.last_price);

  await db.query('UPDATE watches SET in_stock=COALESCE($2,in_stock), last_price=COALESCE($3,last_price), refreshed_at=now() WHERE item_key=$1',
    [w.item_key, view.inStock, sure?.total ?? null]);
  // Las tiendas añadidas avisan por su cuenta en refreshLink; aquí solo cuenta lo que aparece en eBay.
  if (w.notify_stock && w.in_stock === false && view.inStock === true && view.offerCount > 0) {
    await push(db, { title: 'Vuelve a haber stock', body: `${label}${sure ? ` desde ${eur(sure.total)}` : ''}`, url: page });
  }
  if (target && sure && sure.total <= target && (before === null || before > target)) {
    await push(db, { title: `Ha bajado a ${eur(sure.total)}`, body: `${label} en ${sure.source}. Tu objetivo: ${eur(target)}`, url: page });
  }
}

let running = false;
export async function tick(db, deps = {}) {
  if (running) return;
  running = true;
  try {
    const links = await db.query('SELECT * FROM store_links ORDER BY checked_at NULLS FIRST');
    await pool(links, 4, (l) => refreshLink(db, l, deps));
    const watches = await db.query('SELECT * FROM watches ORDER BY refreshed_at NULLS FIRST');
    const every = watchInterval(watches.length) - 30_000;
    const due = watches.filter((w) => !w.refreshed_at || Date.now() - new Date(w.refreshed_at) >= every);
    await pool(due, 3, (w) => refreshWatch(db, w, deps));
    await ebay.saveUsage(db);
    await cardmarket.saveDaily(db);
  } finally { running = false; }
}

async function pool(items, size, fn) {
  const queue = [...items];
  await Promise.all(Array.from({ length: size }, async () => {
    while (queue.length) {
      const x = queue.shift();
      try { await fn(x); } catch (e) { console.error('Actualización:', e.message); }
    }
  }));
}

export function start(db) {
  const run = () => tick(db).catch((e) => console.error('Actualización:', e));
  const first = setTimeout(run, 5_000);
  const timer = setInterval(run, config.refreshMs);
  return () => { clearTimeout(first); clearInterval(timer); };
}
