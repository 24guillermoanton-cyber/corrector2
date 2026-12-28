import test from 'node:test';
import assert from 'node:assert/strict';
import { matchCard, matchSealed, psaGrade, langMatch } from '../server/match.js';
import { splitQuery, normNumber, readPricing } from '../server/tcgdex.js';
import { parseStore, parsePrice, checkStore } from '../server/stores.js';
import { checkUrl, isPublicIp } from '../server/safe-fetch.js';
import { classify } from '../server/cardmarket.js';
import { normalizeGrading } from '../server/ai.js';
import { compact } from '../server/ppt.js';
import { dropOutliers, toOffer } from '../server/ebay.js';
import { pickBest } from '../server/prices.js';
import { ruleAdvice, signals } from '../server/advice.js';
import { parseKey } from '../server/items.js';
import { watchInterval } from '../server/scheduler.js';

const zard = { names: ['Charizard ex'], number: '199', total: 165, setNames: ['151'], grade: 'RAW', lang: 'en' };
const why = (title, extra) => { const r = matchCard(title, { ...zard, ...extra }); return r.ok ? r.doubts : r.why; };

test('anuncios de cartas: acepta la correcta y descarta lo que no es', () => {
  assert.deepEqual(why('Pokemon Charizard ex 199/165 SV 151 NM'), []);
  assert.equal(why('Charizard ex 199/165 PROXY'), 'réplica o producto no oficial');
  assert.equal(why('Charizard ex 199/197 Obsidian Flames'), 'otra expansión');
  assert.equal(why('Charizard ex 6/165 151'), 'otro número');
  assert.equal(why('Pikachu ex 199/165'), 'otro nombre');
  assert.equal(why('Charizard ex 199/165 PSA 10'), 'está gradeada');
  assert.equal(why('Charizard ex 199/165 CGC 9.5'), 'está gradeada');
  assert.equal(why('Charizard ex 199/165 graded', { conditionId: '2750' }), 'está gradeada');
  assert.equal(why('Pokemon 151 choose your card Charizard ex 199/165'), 'lote o "elige tu carta"');
  assert.deepEqual(why('Charizard ex 199 nm'), ['expansión']);
});

test('idioma: confirma, rechaza o deja en duda', () => {
  assert.deepEqual(why('Charizard ex 199/165 151 Español', { lang: 'es' }), []);
  assert.deepEqual(why('Charizard ex 199/165 151', { lang: 'es' }), ['idioma']);
  assert.equal(why('Charizard ex 199/165 151 Japanese', { lang: 'es' }), 'otro idioma');
  assert.equal(why('Charizard ex 199/165 japonesa', { lang: 'en' }), 'otro idioma');
  assert.equal(langMatch('Carta por correo', 'es'), 'unknown');
  assert.equal(matchCard('リザードンex 201/165 sv2a Japanese', { names: ['Charizard ex', 'リザードンex'], number: '201', total: 165, grade: 'RAW', lang: 'ja' }).ok, true);
});

test('nota PSA: solo la nota exacta, nunca promesas', () => {
  assert.equal(psaGrade('Charizard PSA 10 GEM MINT'), '10');
  assert.equal(psaGrade('Charizard PSA GEM MT 10'), '10');
  assert.equal(psaGrade('Charizard PSA9'), '9');
  assert.equal(psaGrade('Charizard PSA 1'), '1');
  for (const t of ['Charizard PSA 10?', 'posible PSA 10', 'PSA ready Charizard', 'Charizard PSA 10 candidate', 'PSA 9 PSA 10', 'raw Charizard']) assert.equal(psaGrade(t), null, t);
  assert.deepEqual(why('Charizard ex 199/165 PSA 10', { grade: 'PSA10' }), []);
  assert.equal(why('Charizard ex 199/165 PSA 9', { grade: 'PSA10' }), 'otra nota');
  assert.equal(why('Charizard ex PSA 10', { number: '10', grade: 'PSA10' }), 'otro número'); // el 10 es la nota
});

test('sellado: distingue tipos y descarta cajas vacías y accesorios', () => {
  const etb = { name: 'Prismatic Evolutions Elite Trainer Box', type: 'etb', lang: 'es' };
  assert.deepEqual(matchSealed('ETB Prismatic Evolutions Español precintada', etb), { ok: true, doubts: [] });
  assert.deepEqual(matchSealed('Pokemon Prismatic Evolutions Elite Trainer Box', etb).doubts, ['idioma']);
  for (const t of ['Prismatic Evolutions ETB empty box', 'Prismatic Evolutions ETB sleeves', 'Acrylic ETB Prismatic Evolutions', 'Prismatic Evolutions booster', 'ETB Obsidian Flames', '2x ETB Prismatic Evolutions', 'ETB Prismatic Evolutions English']) assert.equal(matchSealed(t, etb).ok, false, t);
  assert.equal(matchSealed('151 Booster Bundle', { name: '151 Booster', type: 'sobre', lang: 'en' }).ok, false);
  assert.equal(classify('Scarlet & Violet: 151 Ultra-Premium Collection'), 'upc');
  assert.equal(classify('Paldean Fates Elite Trainer Box'), 'etb');
  assert.equal(classify('Surging Sparks Booster Box'), 'display');
  assert.equal(classify('Surging Sparks Booster'), 'sobre');
  assert.equal(classify('Charizard Sleeves'), null);
});

test('búsqueda: separa nombre y número', () => {
  assert.deepEqual(splitQuery('Charizard 199/165'), { name: 'Charizard', number: '199' });
  assert.deepEqual(splitQuery('mew ex'), { name: 'mew ex', number: null });
  assert.deepEqual(splitQuery('Umbreon TG23'), { name: 'Umbreon', number: 'TG23' });
  assert.equal(normNumber('006'), '6'); assert.equal(normNumber('TG05'), 'tg5');
});

test('precios de TCGdex: normaliza y no inventa ceros', () => {
  const p = readPricing({ variants: { normal: true }, pricing: { cardmarket: { unit: 'EUR', low: 1, trend: 2.5, avg30: 2, avg7: 0 }, tcgplayer: { unit: 'USD', normal: { marketPrice: 3 }, holofoil: { marketPrice: null } } } });
  assert.equal(p.cardmarket.trend, 2.5); assert.equal(p.cardmarket.avg7, null); assert.equal(p.tcgplayer.variants.length, 1);
  assert.deepEqual(readPricing({}), { cardmarket: null, tcgplayer: null });
  assert.equal(readPricing({ variants: { holo: true }, pricing: { cardmarket: { trend: 0, 'trend-holo': 7 } } }).cardmarket.trend, 7);
});

test('tiendas: lee stock y precio de los formatos habituales', async () => {
  const ld = (o) => `<script type="application/ld+json">${JSON.stringify(o)}</script>`;
  assert.deepEqual(parseStore(ld({ '@type': 'Product', name: 'ETB &amp; más', offers: { '@type': 'Offer', price: '54.99', priceCurrency: 'EUR', availability: 'https://schema.org/InStock' } })), { title: 'ETB & más', stock: 'in', price: 54.99, currency: 'EUR' });
  assert.equal(parseStore(ld({ '@graph': [{ '@type': 'BreadcrumbList' }, { '@type': ['Product'], name: 'x', offers: [{ price: 5, availability: 'OutOfStock' }] }] })).stock, 'out');
  assert.equal(parseStore(ld({ '@type': 'ProductGroup', name: 'x', hasVariant: [{ '@type': 'Product', offers: { price: 5, availability: 'http://schema.org/SoldOut' } }, { '@type': 'Product', offers: { price: 6, availability: 'http://schema.org/InStock' } }] })).price, 6);
  assert.equal(parseStore('<p class="stock out-of-stock">Agotado</p>').stock, 'out');
  assert.equal(parseStore('<meta property="product:availability" content="in stock"><meta property="product:price:amount" content="1.234,50">').price, 1234.5);
  assert.equal(parseStore('<html><title>Hola</title>Agotado quizá</html>').stock, 'unknown');
  assert.equal(parsePrice('49,99 €'), 49.99); assert.equal(parsePrice('1.299'), 1299); assert.equal(parsePrice('$1,299.00'), 1299);
  await assert.rejects(checkStore('https://a.com', async () => ({ status: 403, text: '' })), /bloquea/);
});

test('enlaces de tiendas: nunca a la red interna', () => {
  for (const u of ['http://localhost/x', 'http://127.0.0.1/', 'http://169.254.169.254/latest', 'http://[::1]/', 'http://10.0.0.4/', 'file:///etc/passwd', 'https://user:p@a.com', 'https://a.com:8080/', 'http://db.internal/', 'http://2130706433/', 'nada']) assert.throws(() => checkUrl(u), undefined, u);
  assert.equal(checkUrl('https://tienda.es/etb').hostname, 'tienda.es');
  assert.equal(isPublicIp('::ffff:127.0.0.1'), false); assert.equal(isPublicIp('::ffff:7f00:1'), false); assert.equal(isPublicIp('fd00::1'), false); assert.equal(isPublicIp('8.8.8.8'), true); assert.equal(isPublicIp('2606:4700::1111'), true);
});

test('gradeo: porcentajes a 100, topes por trabajar con fotos y potencial coherente', () => {
  const s = (nota) => ({ nota, motivo: '' });
  const g = { probabilidades: [{ nota: 10, porcentaje: 95 }, { nota: 9, porcentaje: 5 }], centrado: s(12), esquinas: s(9.3), bordes: s(9), superficie: s(9), potencial: { nota: 3, explicacion: '' } };
  const a = normalizeGrading(g, true);
  assert.deepEqual(a.probabilidades, [{ nota: 10, porcentaje: 60 }, { nota: 9, porcentaje: 40 }]);
  assert.equal(a.nota, 10); assert.equal(a.centrado.nota, 10); assert.equal(a.esquinas.nota, 9.5); assert.equal(a.potencial.nota, 10);
  const b = normalizeGrading(g, false);
  assert.equal(b.nota, 9); assert.deepEqual(b.rango, [9, 10]);
  assert.equal(normalizeGrading({ ...g, probabilidades: [] }, true).nota, 9);
});

test('ofertas: envío, moneda, atípicos y mejor precio', () => {
  assert.equal(toOffer({ price: { value: '10', currency: 'EUR' }, shippingOptions: [{ shippingCost: { value: '3.5', currency: 'EUR' } }] }).total, 13.5);
  assert.equal(toOffer({ price: { value: '10', currency: 'EUR' } }).shipping, null);
  assert.equal(toOffer({ price: { value: '10', currency: 'USD' } }), null);
  assert.deepEqual(dropOutliers([5, 100, 105, 110, 120].map((total) => ({ total }))).map((o) => o.total), [100, 105, 110, 120]);
  const r = pickBest([{ total: 5, doubts: ['idioma'] }, { total: 8, doubts: [] }]);
  assert.equal(r.best.total, 8); assert.equal(r.cheaperDoubt.total, 5);
  assert.equal(pickBest([]).best, null);
});

test('consejo sin IA: solo opina si hay datos', () => {
  const view = { best: { total: 80 }, offers: [], market: { cardmarket: { trend: 100, avg7: 101, avg30: 100 } } };
  const none = { mejor: [], mercado: [] };
  assert.equal(ruleAdvice(signals(view, none)).decision, 'comprar');
  assert.equal(ruleAdvice(signals({ ...view, best: { total: 120 } }, none)).decision, 'esperar');
  // El mínimo de Cardmarket sin confirmar nunca se presenta como chollo.
  assert.equal(ruleAdvice(signals({ ...view, best: { total: 40, doubts: ['estado'] } }, none)).decision, 'neutral');
  assert.equal(ruleAdvice(signals({ best: null, offers: [], market: {} }, none)).decision, 'sin_datos');
  const hist = { mejor: [{ at: new Date().toISOString(), price: 80 }], mercado: [] };
  assert.equal(signals(view, hist).cambio_7d_historial_propio_pct, null); // un día de historial no es una semana
});

test('ventas cerradas: solo notas PSA enteras con ventas', () => {
  const c = compact({ prices: { market: 300 }, priceHistory: { variants: { Holofoil: { 'Near Mint': { history: [{ date: '2026-12-02', market: 310 }, { date: '2026-12-01', market: 290 }] } } } },
    ebay: { salesByGrade: { psa10: { count: 12, medianPrice: 900, smartMarketPrice: { price: 910, confidence: 'high' } }, psa9: { count: 0 }, cgc10: { count: 4 }, psa8_5: { count: 2 } }, priceHistory: { psa10: { '2026-12-01': { average: 905, count: 2 } } } } });
  assert.deepEqual(Object.keys(c), ['RAW', 'PSA10']); assert.equal(c.PSA10.price, 910);
  assert.deepEqual(c.RAW.series.map((p) => p.price), [290, 310]); assert.deepEqual(compact(null), {});
});

test('claves de artículo y ritmo de eBay', () => {
  assert.equal(parseKey('card:ja:SV2a-201:PSA10').grade, 'PSA10');
  for (const k of ['card:xx:a:RAW', 'card:es:../x:RAW', 'card:es:a:PSA11', 'sealed:es:abc', '']) assert.throws(() => parseKey(k));
  assert.equal(watchInterval(3), 300_000);
  assert.ok(watchInterval(100) * 4000 / 86400_000 >= 100);
});
