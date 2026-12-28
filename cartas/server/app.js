import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import * as ai from './ai.js';
import { enoughData, ruleAdvice, signals } from './advice.js';
import * as cardmarket from './cardmarket.js';
import { config } from './config.js';
import * as ebay from './ebay.js';
import { SourceError } from './http.js';
import { GRADES, LANGS, UserError, parseKey } from './items.js';
import * as ppt from './ppt.js';
import { getItem, history, publicLink } from './prices.js';
import { notify, publicKey } from './push.js';
import { checkUrl } from './safe-fetch.js';
import { refreshLink } from './scheduler.js';
import { checkStore, storeName } from './stores.js';
import * as tcgdex from './tcgdex.js';

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const SESSION_DAYS = 180;
const ADVICE_TTL = 6 * 3600_000;
const wrap = (fn) => (req, res, next) => fn(req, res).catch(next);

export function createApp({ db, password = config.appPassword, check = checkStore }) {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set({
      'Content-Security-Policy': "default-src 'self'; img-src 'self' https: data: blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
      'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
    });
    next();
  });
  app.use(express.static(PUBLIC, { setHeaders: (res) => res.set('Cache-Control', 'no-cache') }));
  app.get('/api/health', (req, res) => res.json({ ok: true }));

  // ---------- Acceso: un solo código personal ----------
  const secret = crypto.createHash('sha256').update(`cartalab:${password}`).digest();
  const sign = (exp) => crypto.createHmac('sha256', secret).update(String(exp)).digest('base64url');
  const same = (a, b) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && crypto.timingSafeEqual(x, y); };
  const logged = (req) => {
    if (!password) return true;
    const [exp, mac] = (req.headers.cookie || '').match(/(?:^|;\s*)cl_session=([^;]+)/)?.[1].split('.') || [];
    return Boolean(mac && Number(exp) > Date.now() && same(mac, sign(exp)));
  };
  const attempts = new Map();

  // Solo JSON y desde la propia app: otra web no puede usar la sesión.
  app.use('/api', (req, res, next) => {
    if (req.method === 'GET') return next();
    const origin = req.headers.origin;
    if (!/^application\/json\b/.test(req.headers['content-type'] || '') || (origin && origin.replace(/^https?:\/\//, '') !== req.headers.host)) return res.status(403).json({ error: 'Petición no permitida' });
    return next();
  });
  app.post('/api/login', express.json({ limit: '2kb' }), (req, res) => {
    const now = Date.now();
    const a = attempts.get(req.ip) || { n: 0, until: now + 15 * 60_000 };
    if (now > a.until) { a.n = 0; a.until = now + 15 * 60_000; }
    if (a.n >= 10) return res.status(429).json({ error: 'Demasiados intentos. Espera 15 minutos.' });
    if (password && !same(crypto.createHash('sha256').update(String(req.body?.code || '')).digest('hex'), crypto.createHash('sha256').update(password).digest('hex'))) {
      a.n++; attempts.set(req.ip, a);
      if (attempts.size > 5000) attempts.clear();
      return res.status(401).json({ error: 'Código incorrecto' });
    }
    const exp = now + SESSION_DAYS * 86400_000;
    res.cookie('cl_session', `${exp}.${sign(exp)}`, { httpOnly: true, sameSite: 'lax', secure: config.production, maxAge: SESSION_DAYS * 86400_000, encode: String });
    return res.json({ ok: true });
  });
  app.use('/api', (req, res, next) => (logged(req) ? next() : res.status(401).json({ error: 'Introduce tu código' })));

  const json = express.json({ limit: '1mb' });
  const photos = express.json({ limit: '24mb' });

  app.get('/api/meta', (req, res) => res.json({
    langs: LANGS, grades: GRADES, vapidKey: publicKey(), refreshMs: config.refreshMs, services: { claude: ai.enabled(), ebay: ebay.enabled(), sales: ppt.enabled() },
  }));

  // ---------- Búsqueda ----------
  const lang = (v) => { if (!LANGS[v]) throw new UserError('Idioma no válido'); return v; };
  app.get('/api/cards', wrap(async (req, res) => {
    const q = String(req.query.q || '').trim().slice(0, 80);
    if (q.length < 2) return res.json([]);
    return res.json(await tcgdex.searchCards(lang(req.query.lang), q));
  }));
  app.get('/api/sealed', wrap(async (req, res) => {
    res.json(await cardmarket.searchSealed(String(req.query.q || '').slice(0, 80), String(req.query.type || '')));
  }));
  app.post('/api/identify', photos, wrap(async (req, res) => {
    const id = await ai.identify(req.body.photo);
    if (!id.es_carta_pokemon) throw new UserError('No reconozco una carta Pokémon en la foto');
    res.json({ id, candidates: await candidates(id) });
  }));

  // ---------- Ficha ----------
  app.get('/api/items/:key', wrap(async (req, res) => {
    const [view, [watch]] = [await getItem(db, req.params.key), await db.query('SELECT target_price, notify_stock FROM watches WHERE item_key=$1', [req.params.key])];
    res.json({ ...view, history: await history(db, req.params.key), watch: watch ? { targetPrice: watch.target_price == null ? null : Number(watch.target_price) } : null });
  }));
  app.get('/api/items/:key/advice', wrap(async (req, res) => {
    const { key } = parseKey(req.params.key);
    const view = await getItem(db, key);
    const sig = signals(view, await history(db, key));
    if (!ai.enabled() || !enoughData(sig)) return res.json(ruleAdvice(sig));
    const saved = await db.getKv(`advice:${key}`);
    const moved = saved && Math.abs((saved.price - sig.mejor_precio) / saved.price) > 0.05;
    if (saved && !moved && Date.now() - saved.at < ADVICE_TTL) return res.json({ ...saved.advice, at: saved.at });
    try {
      const advice = await ai.advise(view, sig);
      const at = Date.now();
      await db.setKv(`advice:${key}`, { advice, at, price: sig.mejor_precio });
      return res.json({ ...advice, at });
    } catch (e) { return res.json({ ...ruleAdvice(sig), aviso: e.message }); }
  }));
  app.put('/api/items/:key/watch', json, wrap(async (req, res) => {
    const { key } = parseKey(req.params.key);
    const target = req.body.targetPrice == null || req.body.targetPrice === '' ? null : Number(req.body.targetPrice);
    if (target !== null && !(target > 0 && target < 1e7)) throw new UserError('El precio objetivo no es válido');
    const v = await getItem(db, key);
    await db.query(
      `INSERT INTO watches(item_key, name, detail, image, target_price, in_stock, last_price) VALUES($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (item_key) DO UPDATE SET target_price=EXCLUDED.target_price, last_price=EXCLUDED.last_price`,
      [key, v.name, v.kind === 'card' ? `${v.setName || ''} · ${v.number}` : v.category, v.image?.replace('/high.', '/low.') || null, target, v.inStock,
        v.best && !v.best.doubts?.length ? v.best.total : null]);
    res.json({ ok: true });
  }));
  app.delete('/api/items/:key/watch', wrap(async (req, res) => {
    await db.query('DELETE FROM watches WHERE item_key=$1', [parseKey(req.params.key).key]);
    res.json({ ok: true });
  }));
  app.get('/api/watches', wrap(async (req, res) => {
    const rows = await db.query('SELECT * FROM watches ORDER BY created_at DESC');
    res.json(rows.map((w) => ({
      key: w.item_key, name: w.name, detail: w.detail, image: w.image, inStock: w.in_stock, refreshedAt: w.refreshed_at,
      targetPrice: w.target_price == null ? null : Number(w.target_price), lastPrice: w.last_price == null ? null : Number(w.last_price),
    })));
  }));

  // ---------- Tiendas vigiladas ----------
  app.get('/api/stores', wrap(async (req, res) => res.json((await db.query('SELECT * FROM store_links ORDER BY id DESC')).map(publicLink))));
  app.post('/api/stores', json, wrap(async (req, res) => {
    const url = checkUrl(String(req.body.url || '').trim().slice(0, 2000)).href;
    const itemKey = req.body.itemKey ? parseKey(req.body.itemKey).key : null;
    const [{ n }] = await db.query('SELECT count(*)::int AS n FROM store_links');
    if (n >= 200) throw new UserError('Has llegado al máximo de 200 enlaces');
    const [dup] = await db.query('SELECT * FROM store_links WHERE url=$1 AND item_key IS NOT DISTINCT FROM $2', [url, itemKey]);
    const link = dup || (await db.query('INSERT INTO store_links(item_key, url, store) VALUES($1,$2,$3) RETURNING *', [itemKey, url, storeName(url)]))[0];
    await refreshLink(db, link, { check });
    res.json(publicLink((await db.query('SELECT * FROM store_links WHERE id=$1', [link.id]))[0]));
  }));
  app.delete('/api/stores/:id', wrap(async (req, res) => {
    await db.query('DELETE FROM store_links WHERE id=$1', [Number(req.params.id) || 0]);
    res.json({ ok: true });
  }));
  app.post('/api/items/:key/find-stores', json, wrap(async (req, res) => {
    const item = parseKey(req.params.key);
    if (item.kind !== 'sealed') throw new UserError('Solo para producto sellado');
    const p = await cardmarket.getSealed(item.ref);
    if (!p) throw new UserError('No se encuentra ese producto', 404);
    const found = await ai.findStores(p.name, item.lang);
    const out = await Promise.all(found.slice(0, 25).map(async ({ url, title }) => {
      try {
        const r = await check(checkUrl(url).href);
        return r.price && r.stock !== 'unknown' ? { url, store: storeName(url), title: r.title || title, price: r.price, currency: r.currency, stock: r.stock } : null;
      } catch { return null; }
    }));
    res.json(out.filter(Boolean).sort((a, b) => (a.stock === b.stock ? a.price - b.price : a.stock === 'in' ? -1 : 1)));
  }));

  // ---------- Gradeo ----------
  app.post('/api/grade', photos, wrap(async (req, res) => {
    const { front, back, extra1, extra2, thumb } = req.body;
    const result = await ai.grade({ front, back, extra1, extra2 });
    if (!result.foto_valida) throw new UserError(result.problema_foto || 'No se puede valorar la carta con esta foto. Repítela con más luz y sin funda.', 422);
    const found = await candidates(result.carta).catch(() => []);
    const saved = { ...result, card: found[0] || null };
    const [row] = await db.query('INSERT INTO gradings(result, thumb) VALUES($1::jsonb,$2) RETURNING id, at', [JSON.stringify(saved), jpeg(thumb)]);
    res.json({ id: row.id, at: row.at, ...saved });
  }));
  app.get('/api/gradings', wrap(async (req, res) => {
    const rows = await db.query('SELECT id, result, at FROM gradings ORDER BY id DESC LIMIT 60');
    res.json(rows.map((r) => ({ id: r.id, at: r.at, ...r.result })));
  }));
  app.get('/api/gradings/:id/thumb', wrap((req, res) => sendPhoto(res, 'SELECT thumb AS photo FROM gradings WHERE id=$1', req.params.id)));
  app.delete('/api/gradings/:id', wrap(async (req, res) => {
    await db.query('DELETE FROM gradings WHERE id=$1', [Number(req.params.id) || 0]);
    res.json({ ok: true });
  }));

  // ---------- Álbum ----------
  app.get('/api/sets', wrap(async (req, res) => res.json(await tcgdex.listSets(lang(req.query.lang)))));
  app.get('/api/album', wrap(async (req, res) => {
    const rows = await db.query('SELECT lang, set_id, max(set_name) AS set_name, count(*)::int AS have, max(id) AS last FROM album_cards GROUP BY lang, set_id ORDER BY max(id) DESC');
    res.json(await Promise.all(rows.map(async (r) => {
      const set = await tcgdex.getSet(r.lang, r.set_id).catch(() => null);
      return { lang: r.lang, setId: r.set_id, name: r.set_name, have: r.have, total: set?.cards.length ?? null, cover: r.last };
    })));
  }));
  app.get('/api/album/:lang/:set', wrap(async (req, res) => {
    const set = await tcgdex.getSet(lang(req.params.lang), req.params.set);
    if (!set) throw new UserError('No se encuentra esa colección', 404);
    const mine = await db.query('SELECT id, card_id FROM album_cards WHERE lang=$1 AND set_id=$2', [req.params.lang, req.params.set]);
    const map = new Map(mine.map((m) => [m.card_id, m.id]));
    res.json({ ...set, lang: req.params.lang, have: mine.length, cards: set.cards.map((c) => ({ ...c, photoId: map.get(c.id) ?? null })) });
  }));
  app.post('/api/album', photos, wrap(async (req, res) => {
    const card = await tcgdex.getCard(lang(req.body.lang), String(req.body.cardId || '').slice(0, 60));
    if (!card) throw new UserError('No se encuentra esa carta en ese idioma', 404);
    const photo = jpeg(req.body.photo);
    if (!photo) throw new UserError('La foto no es válida');
    const [row] = await db.query(
      `INSERT INTO album_cards(lang, set_id, set_name, card_id, local_id, name, photo) VALUES($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (lang, card_id) DO UPDATE SET photo=EXCLUDED.photo, at=now() RETURNING id`,
      [req.body.lang, card.set.id, card.set.name, card.id, card.localId, card.name, photo]);
    res.json({ id: row.id, lang: req.body.lang, setId: card.set.id, name: card.name });
  }));
  app.get('/api/album-photo/:id', wrap((req, res) => sendPhoto(res, 'SELECT photo FROM album_cards WHERE id=$1', req.params.id)));
  app.delete('/api/album-photo/:id', wrap(async (req, res) => {
    await db.query('DELETE FROM album_cards WHERE id=$1', [Number(req.params.id) || 0]);
    res.json({ ok: true });
  }));

  // ---------- Avisos ----------
  app.get('/api/alerts', wrap(async (req, res) => res.json(await db.query('SELECT id, title, body, url, at FROM alerts ORDER BY id DESC LIMIT 50'))));
  app.post('/api/push', json, wrap(async (req, res) => {
    const sub = req.body.sub;
    if (!sub?.keys?.p256dh || !sub.keys.auth) throw new UserError('Suscripción no válida');
    checkUrl(String(sub.endpoint));
    await db.query('INSERT INTO push_subs(endpoint, sub) VALUES($1,$2::jsonb) ON CONFLICT (endpoint) DO UPDATE SET sub=EXCLUDED.sub', [sub.endpoint, JSON.stringify(sub)]);
    res.json({ sent: await notify(db, { title: 'Avisos activados', body: 'Te llegarán aquí los restocks y las bajadas de precio.', url: '/#/avisos' }) });
  }));

  async function sendPhoto(res, sql, id) {
    const [row] = await db.query(sql, [Number(id) || 0]);
    if (!row?.photo) return res.status(404).end();
    return res.set({ 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, no-cache' }).send(Buffer.from(row.photo));
  }

  app.use('/api', (req, res) => res.status(404).json({ error: 'No existe' }));
  app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'La foto pesa demasiado' });
    if (err instanceof UserError || (err.status >= 400 && err.status < 500 && err.expose)) return res.status(err.status).json({ error: err.message });
    if (err instanceof SourceError) return res.status(502).json({ error: err.message });
    console.error(err);
    return res.status(500).json({ error: 'Algo ha fallado en el servidor' });
  });
  return app;
}

function jpeg(dataUrl) {
  const m = String(dataUrl || '').match(/^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/);
  const buf = m && Buffer.from(m[1], 'base64');
  return buf && buf[0] === 0xff && buf[1] === 0xd8 ? buf : null;
}

/** Cartas del catálogo que encajan con lo leído en la foto; primero las que coinciden en total de la colección. */
export async function candidates(id) {
  const number = id.numero ? tcgdex.normNumber(id.numero) : '';
  let list = [];
  let lang = id.idioma;
  for (const [l, name] of [[id.idioma, id.nombre], [id.idioma, ''], ['en', id.nombre_ingles]]) {
    if (!name && !number) continue;
    list = await tcgdex.searchCards(l, name || id.numero);
    if (number) list = list.filter((c) => tcgdex.normNumber(c.number) === number);
    if (list.length) { lang = l; break; }
  }
  if (id.total && list.length > 1) {
    const sets = new Map((await tcgdex.listSets(lang)).map((s) => [s.id, s.official]));
    const fits = (c) => (sets.get(c.id.slice(0, c.id.lastIndexOf('-'))) === Number(String(id.total).replace(/\D/g, '')) ? 0 : 1);
    list = list.slice().sort((a, b) => fits(a) - fits(b));
  }
  return list.slice(0, 12);
}
