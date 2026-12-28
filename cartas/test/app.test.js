// Arranca el servidor real con base de datos en memoria. Las APIs externas se sustituyen por datos de prueba.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';

process.env.EBAY_CLIENT_ID = 'id'; process.env.EBAY_CLIENT_SECRET = 'secret';
const { createApp } = await import('../server/app.js');
const { openDb } = await import('../server/db.js');
const { initPush } = await import('../server/push.js');
const ai = await import('../server/ai.js');
const { refreshLink, refreshWatch } = await import('../server/scheduler.js');

const JPG = `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString('base64')}`;
const card = { id: 'sv03.5-199', localId: '199', name: 'Charizard ex', image: 'https://img/x', dexId: [6], variants: { holo: true }, set: { id: 'sv03.5', name: '151', cardCount: { official: 165, total: 207 } }, pricing: { cardmarket: { unit: 'EUR', updated: '2026-12-28', low: 120, trend: 200, avg1: 201, avg7: 205, avg30: 210 } } };
const sale = (title, value, conditionId) => ({ title, itemWebUrl: 'https://www.ebay.es/itm/1', price: { value: String(value), currency: 'EUR' }, conditionId, shippingOptions: [{ shippingCost: { value: '5', currency: 'EUR' } }] });
let ebay = []; const ebayUrls = [];
const real = globalThis.fetch;
globalThis.fetch = async (url, opts) => {
  const u = String(url);
  const json = (x, status = 200) => new Response(JSON.stringify(x), { status, headers: { 'content-type': 'application/json' } });
  if (u.startsWith('http://127.0.0.1')) return real(url, opts);
  if (u.includes('oauth2/token')) return json({ access_token: 't', expires_in: 7200 });
  if (u.includes('item_summary')) { ebayUrls.push(u); return json({ itemSummaries: ebay }); }
  if (/\/(es|en)\/cards\/sv03\.5-199$/.test(u)) return json(card);
  if (/\/cards\?/.test(u)) return json([{ id: card.id, localId: '199', name: card.name }, { id: 'sv03.5-006', localId: '006', name: card.name }]);
  if (/\/sets\/sv03\.5$/.test(u)) return json({ ...card.set, cards: [{ id: card.id, localId: '199', name: card.name }, { id: 'sv03.5-006', localId: '006', name: card.name }] });
  if (/\/sets$/.test(u)) return json([card.set]);
  if (u.includes('products_nonsingles')) return json({ createdAt: '2026-12-28', products: [{ idProduct: 7, name: '151 Elite Trainer Box', categoryName: 'Pokémon Elite Trainer Boxes', dateAdded: '2023-09-01' }, { idProduct: 8, name: '151 Sleeves', categoryName: 'Sleeves', dateAdded: '2023-09-01' }] });
  if (u.includes('price_guide')) return json({ createdAt: '2026-12-28', priceGuides: [{ idProduct: 7, low: 90, trend: 100, avg30: 95 }] });
  return json({}, 404);
};

let db, server, base, cookie = '', store = { title: 'ETB', stock: 'out', price: 50, currency: 'EUR' };
const req = async (method, path, body, headers = {}) => {
  const r = await real(base + path, { method, headers: { 'content-type': 'application/json', cookie, ...headers }, body: body && JSON.stringify(body) });
  const set = r.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
  return { status: r.status, data: r.headers.get('content-type')?.includes('json') ? await r.json() : await r.arrayBuffer() };
};
before(async () => {
  db = await openDb({ dataDir: 'memory' }); await initPush(db);
  server = createApp({ db, password: 'secreto1', check: async () => { if (store instanceof Error) throw store; return store; } }).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { server.closeAllConnections(); server.close(); await db.close(); });

test('sin código no se entra; con código sí', async () => {
  assert.equal((await req('GET', '/api/meta')).status, 401);
  assert.equal((await req('POST', '/api/login', { code: 'mal' })).status, 401);
  assert.equal((await req('POST', '/api/login', { code: 'secreto1' }, { origin: 'https://otra.com' })).status, 403);
  assert.equal((await req('POST', '/api/login', { code: 'secreto1' }, { origin: 'null' })).status, 403);
  assert.equal((await req('POST', '/api/login', { code: 'secreto1' })).status, 200);
  const good = cookie; cookie = good.replace(/=\d/, '=9');
  assert.equal((await req('GET', '/api/meta')).status, 401);
  cookie = good;
  assert.equal((await req('GET', '/api/meta')).data.langs.ja, 'Japonés');
});

test('ficha de carta: lo más barato fiable con envío, y guarda historial', async () => {
  ebay = [sale('Charizard ex 199/165 PROXY', 100, '4000'), sale('Charizard ex 199/165 151', 150, '4000'), sale('Charizard ex 199/165 151 español', 170, '4000')];
  const { status, data } = await req('GET', '/api/items/card:es:sv03.5-199:RAW');
  assert.equal(status, 200);
  assert.equal(data.best.total, 175); assert.equal(data.best.source, 'eBay');
  assert.equal(data.cheaperDoubt.source, 'Cardmarket'); assert.equal(data.offers.length, 2);
  assert.equal(data.history.mejor.at(-1).price, 175); assert.equal(data.history.mercado.at(-1).price, 200);
  assert.ok(decodeURIComponent(ebayUrls.at(-1)).includes('conditionIds:{4000}'));
});

test('ficha PSA: solo esa nota y sin mezclar precios de carta suelta', async () => {
  ebay = [sale('Charizard ex 199/165 PSA 9', 200, '2750'), sale('Charizard ex 199/165 PSA 10', 900, '2750')];
  const { data } = await req('GET', '/api/items/card:en:sv03.5-199:PSA10');
  assert.equal(data.best.total, 905); assert.deepEqual(data.market, { rawReference: 200 });
});

test('una carta que no existe en un idioma da 404', async () => {
  assert.equal((await req('GET', '/api/items/card:ja:sv03.5-199:RAW')).status, 404);
  assert.equal((await req('GET', '/api/items/loquesea')).status, 400);
});

test('sellado: busca ETB en español y descarta fundas', async () => {
  const { data } = await req('GET', '/api/sealed?q=etb%20151');
  assert.deepEqual(data.map((p) => [p.id, p.price]), [[7, 100]]);
  assert.equal((await req('GET', '/api/sealed?q=sleeves')).data.length, 0);
});

test('restock: avisa una vez al pasar de agotado a disponible, y un fallo de lectura no engaña', async () => {
  const sent = []; const push = async (_, n) => { sent.push(n); };
  const { data: link } = await req('POST', '/api/stores', { url: 'https://tienda.es/etb', itemKey: 'sealed:es:7' });
  assert.equal(link.stock, 'out');
  const row = async () => (await db.query('SELECT * FROM store_links WHERE id=$1', [link.id]))[0];
  await refreshLink(db, await row(), { check: async () => { throw new Error('caída'); }, push });
  assert.equal((await row()).stock, 'unknown'); assert.equal(sent.length, 0);
  const inStock = async () => ({ title: 'ETB', stock: 'in', price: 49.9, currency: 'EUR' });
  await refreshLink(db, await row(), { check: inStock, push });
  await refreshLink(db, await row(), { check: inStock, push });
  assert.equal(sent.length, 1); assert.match(sent[0].title, /Restock en tienda\.es/);
  ebay = [];
  const { data } = await req('GET', '/api/items/sealed:es:7');
  assert.equal(data.best.source, 'tienda.es'); assert.equal(data.inStock, true);
  assert.equal((await req('POST', '/api/stores', { url: 'http://127.0.0.1/admin' })).status, 400);
});

test('precio objetivo: avisa al cruzarlo, no en cada revisión', async () => {
  const sent = []; const push = async (_, n) => { sent.push(n); };
  const key = 'card:es:sv03.5-199:RAW';
  assert.equal((await req('PUT', `/api/items/${key}/watch`, { targetPrice: '160' })).status, 200);
  assert.equal((await req('PUT', `/api/items/${key}/watch`, { targetPrice: 'x' })).status, 400);
  const w = async () => (await db.query('SELECT * FROM watches WHERE item_key=$1', [key]))[0];
  const view = (total) => async () => ({ best: { total, source: 'eBay', doubts: [] }, inStock: true, offerCount: 1 });
  for (const p of [170, 155, 154, 170, 150]) await refreshWatch(db, await w(), { load: view(p), push });
  assert.equal(sent.length, 2);
  await refreshWatch(db, await w(), { load: async () => ({ best: null, inStock: null, offerCount: 0 }), push });
  assert.equal(sent.length, 2);
});

test('álbum: guarda la foto, muestra el progreso y la sirve solo con sesión', async () => {
  const { data } = await req('POST', '/api/album', { lang: 'es', cardId: card.id, photo: JPG });
  const set = (await req('GET', '/api/album/es/sv03.5')).data;
  assert.equal(set.have, 1); assert.equal(set.cards[0].photoId, data.id); assert.equal(set.cards[1].photoId, null);
  assert.deepEqual((await req('GET', '/api/album')).data.map((a) => [a.have, a.total]), [[1, 2]]);
  assert.equal(Buffer.from((await req('GET', `/api/album-photo/${data.id}`)).data)[0], 0xff);
  assert.equal((await real(`${base}/api/album-photo/${data.id}`)).status, 401);
  assert.equal((await req('POST', '/api/album', { lang: 'es', cardId: card.id, photo: 'data:image/jpeg;base64,PGh0bWw+' })).status, 400);
});

test('IA: gradea, enlaza con el catálogo y avisa si la foto no vale', async () => {
  const s = { nota: 9, motivo: 'ok' };
  const reply = { foto_valida: true, problema_foto: '', carta: { es_carta_pokemon: true, nombre: 'Charizard ex', nombre_ingles: 'Charizard ex', numero: '199', total: '165', idioma: 'es' }, centrado_frontal: '55/45', centrado_trasero: '', centrado: s, esquinas: s, bordes: s, superficie: s, defectos: [], probabilidades: [{ nota: 9, porcentaje: 70 }, { nota: 8, porcentaje: 30 }], potencial: { nota: 10, explicacion: 'x' }, resumen: 'x' };
  let sent; let out = { stop_reason: 'end_turn', parsed_output: reply };
  ai.useClient({ beta: { messages: { parse: async (p) => { sent = p; return out; } } } });
  const { status, data } = await req('POST', '/api/grade', { front: JPG, thumb: JPG });
  assert.equal(status, 200); assert.equal(data.nota, 9); assert.equal(data.card.id, card.id); assert.equal(data.conReverso, false);
  assert.equal(sent.messages[0].content.filter((c) => c.type === 'image').length, 1);
  out = { stop_reason: 'end_turn', parsed_output: { ...reply, foto_valida: false, problema_foto: 'Está borrosa' } };
  assert.deepEqual(await req('POST', '/api/grade', { front: JPG }), { status: 422, data: { error: 'Está borrosa' } });
  out = { stop_reason: 'refusal', parsed_output: null };
  assert.equal((await req('POST', '/api/grade', { front: JPG })).status, 502);
  assert.equal((await req('POST', '/api/grade', {})).status, 400);
});
