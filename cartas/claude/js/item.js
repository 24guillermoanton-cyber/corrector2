import { ruleAdvice, signals } from './advice.js';
import { priceChart } from './chart.js';
import { getItem, saved } from './datos.js';
import { advise, findOffers } from './ia.js';
import { GRADES, LANGS } from './items.js';
import { ago, errorBox, external, gradeName, h, itemHref, langSelect, money, nav, spinner, toast, topBar, waiting } from './ui.js';

const FRESH = 24 * 3600_000; // una oferta de ayer ya no es «el precio de compra»
const pickVersion = {};
let searchOn = null; // al elegir una nota PSA se busca sin tener que pulsar nada más

export async function itemView(root, key) {
  const [kind, lang, ref, grade] = key.split(':');
  const go = (k, search) => { searchOn = search ? k : null; nav.go(itemHref(k), true); };
  const body = h('div', {}, spinner());
  root.replaceChildren(topBar('', kind === 'card' ? '#/cartas' : '#/sellado'), body);
  const selectors = h('div', { class: 'row' },
    kind === 'card' && h('label', { class: 'lab grow' }, 'Estado', h('select', { onchange: (e) => go(`card:${lang}:${ref}:${e.target.value}`, e.target.value !== 'RAW') }, GRADES.map((g) => h('option', { value: g, selected: g === grade }, gradeName(g))))),
    langSelect(lang, (l) => go([kind, l, ref, grade].filter(Boolean).join(':'))));
  const load = async () => {
    try {
      const [v, found, watch] = await Promise.all([getItem(key, pickVersion[ref]), saved.get('ofertas', key).catch(() => null), saved.get('avisos', key).catch(() => null)]);
      if (!body.isConnected) return;
      const auto = searchOn === key && !(found && Date.now() - new Date(found.at) < FRESH); searchOn = null;
      body.replaceChildren(...draw(v, found, watch, selectors, load, auto));
    } catch (e) {
      body.replaceChildren(selectors, h('div', { style: 'height:14px' }), e.status === 404 && kind === 'card'
        ? h('div', { class: 'note stack' }, h('p', {}, `Esta edición no existe en ${LANGS[lang].toLowerCase()}. Las cartas asiáticas tienen colecciones y números propios.`), h('a', { class: 'btn thin', href: `#/cartas?lang=${lang}` }, `Buscar en ${LANGS[lang].toLowerCase()}`))
        : errorBox(e, () => { body.replaceChildren(spinner()); load(); }));
    }
  };
  await load();
}

/** Junta el precio diario de Cardmarket con lo encontrado en internet. */
function build(v, found) {
  const fresh = found && Date.now() - new Date(found.at) < FRESH ? found : null;
  const raw = v.kind === 'sealed' || v.grade === 'RAW', cm = raw ? v.cm : null;
  const offers = fresh?.offers || [];
  const buyable = offers.filter((o) => o.stock !== 'no');
  const cmOffer = cm?.low ? { source: 'Cardmarket', url: v.cardmarketUrl, price: cm.low, total: cm.low, shipping: null, currency: 'EUR', stock: 'si', doubts: v.kind === 'card' ? ['idioma', 'estado'] : ['idioma'] } : null;
  const sure = buyable.filter((o) => !o.doubts.length && o.currency === 'EUR');
  const any = buyable.find((o) => o.currency === 'EUR') || buyable[0] || null;
  let head = null;
  if (sure[0]) head = { label: 'Compra desde', o: sure[0] };
  else if (v.kind === 'sealed' && cmOffer) head = { label: 'Compra desde', o: cmOffer };
  else if (cm?.trend) head = { label: 'Precio de mercado hoy', value: cm.trend, o: null };
  else if (any) head = { label: 'Compra desde', o: any };
  else if (cmOffer) head = { label: 'Compra desde', o: cmOffer };
  const hist = { mercado: raw ? v.history : [] };
  if (found?.hist?.length) hist.mejor = found.hist;
  return { fresh, raw, cm, offers, cmOffer, head, hist };
}

function draw(v, found, watch, selectors, reload, auto) {
  const b = build(v, found), { head, cm } = b, o = head?.o;
  const area = h('div');
  const search = async () => {
    area.replaceChildren(waiting('Buscando en tiendas de verdad. Suele tardar entre medio minuto y dos.')); btn.disabled = true;
    try {
      const r = await findOffers(v);
      const at = new Date().toISOString();
      const best = r.offers.find((x) => x.stock !== 'no' && x.currency === 'EUR');
      const hist = [...(found?.hist || []), ...(best ? [{ at, price: best.total }] : [])].slice(-200);
      const doc = { at, name: v.name, ...r, hist };
      try { await saved.set('ofertas', v.key, doc); } catch { /* se enseña igual aunque no se pueda guardar */ }
      if (!area.isConnected) return;
      area.closest('.ficha').replaceWith(draw(v, doc, watch, selectors, reload)[0]);
      if (!r.offers.length) toast('No he encontrado ofertas con precio a la vista');
    } catch (e) { area.replaceChildren(errorBox(e)); btn.disabled = false; }
  };
  const btn = h('button', { class: `btn wide ${head ? '' : 'main'}`, onclick: search }, b.fresh ? 'Volver a buscar el más barato' : 'Buscar el más barato ahora');
  const parts = [
    h('section', {}, h('p', { class: 'small dim' }, head ? head.label : b.fresh?.sale ? 'Se vende por' : 'Precio de compra'),
      h('p', { class: 'big' }, o ? money(o.total, o.currency) : head ? money(head.value) : b.fresh?.sale ? money(b.fresh.sale.price, b.fresh.sale.currency) : 'Sin mirar'),
      o ? h('p', { class: 'small' }, `En ${o.source}`, o.shipping ? `, con ${money(o.shipping, o.currency)} de envío` : o.shipping === 0 ? ', envío gratis' : ', envío aparte', o !== b.cmOffer && `. Encontrado ${ago(b.fresh.at)}.`, o !== b.cmOffer && o.currency === 'EUR' && b.cmOffer?.total < o.total && ` En Cardmarket hay desde ${money(b.cmOffer.total)}, sin confirmar ${list(b.cmOffer.doubts)}.`)
        : head ? h('p', { class: 'small' }, b.cmOffer ? `En Cardmarket hay desde ${money(b.cmOffer.total)}, en cualquier idioma y estado.` : 'Tendencia de venta en Cardmarket.')
          : h('p', { class: 'small' }, b.fresh ? (b.fresh.sale ? 'Última venta encontrada. Ahora no hay anuncios con precio a la vista.' : 'No he encontrado anuncios con precio a la vista.') : 'Nadie publica un precio diario de esto. Lo busco ahora en internet.'),
      v.kind === 'sealed' && h('p', { style: 'margin-top:8px' }, o ? h('span', { class: 'pill good' }, 'Hay unidades a la venta') : h('span', { class: 'pill' }, 'Stock sin confirmar'))),
    h('div', { style: 'margin:14px 0 4px' }, h('h3', {}, v.name), h('p', { class: 'small dim' }, v.kind === 'card' ? [v.en !== v.name && v.en, v.setName, v.official ? `${v.number}/${v.official}` : v.number, v.rarity].filter(Boolean).join(' · ') : 'Producto sellado')),
    h('div', { class: 'stack', style: 'margin-top:12px' },
      (o || b.raw) && external(o?.url || v.cardmarketUrl, { class: 'btn main wide' }, `Comprar en ${o?.source || 'Cardmarket'}`),
      o?.doubts.length > 0 && h('p', { class: 'note' }, `Comprueba ${list(o.doubts)} antes de pagar.`),
      selectors,
      v.other?.length > 0 && b.raw && h('label', { class: 'lab' }, 'Versión', h('select', { onchange: (e) => { pickVersion[v.key.split(':')[2]] = Number(e.target.value); reload(); } }, h('option', { value: v.main, selected: v.id === v.main }, 'Normal'), v.other.map(([n, id]) => h('option', { value: id, selected: v.id === id }, n)))),
      v.kind === 'card' && !v.translated && h('p', { class: 'small dim' }, `Esta carta no consta en ${LANGS[v.lang].toLowerCase()} en el catálogo: el nombre sale en ${/[\u3040-\u30ff\u4e00-\u9fff]/.test(v.name) ? 'japonés' : 'inglés'}.`),
      btn, area, watchBox(v, watch, reload)),
    h('h2', {}, '¿Compro o espero?'), advice(v, b),
    h('h2', {}, 'Evolución del precio'), chart(v, b),
    h('h2', {}, 'Dónde está más barato'), sites(v, b),
    references(v, b),
    h('p', { class: 'small dim', style: 'margin-top:22px' }, `Precios de Cardmarket del ${new Date(v.at).toLocaleDateString('es-ES', { day: 'numeric', month: 'long' })}: los publica una vez al día y mezclan idiomas. Las ofertas de tiendas se miran en el momento, al pulsar buscar.`),
  ];
  if (auto) queueMicrotask(search);
  return [h('div', { class: 'ficha' }, parts)];
}
const ART = { idioma: 'el idioma', estado: 'el estado', colección: 'la colección', vigencia: 'que siga a la venta' };
const list = (d) => d.map((x) => ART[x] || x).join(' y ');

function advice(v, b) {
  const view = { best: b.head?.o || b.cmOffer, offers: b.offers.filter((o) => o.currency === 'EUR'), market: { cardmarket: b.cm }, sales: null, kind: v.kind };
  const sig = signals(view, { mejor: b.hist.mejor || [], mercado: b.hist.mercado });
  const box = h('div', { class: 'panel advice' });
  const paint = (a, sources = []) => {
    box.className = `panel advice ${a.decision}`;
    box.replaceChildren(...[h('h3', {}, a.titulo), h('p', {}, a.decision === 'sin_datos' ? (b.raw ? 'Todavía no hay bastantes precios para comparar.' : 'De las cartas PSA no hay precio diario. Pregunta a la IA y mira las noticias y ventas recientes.') : a.motivo),
      a.precio_objetivo && h('p', {}, 'Buen precio para comprar: ', h('b', { class: 'num' }, money(a.precio_objetivo))),
      sources.length > 0 && h('p', { class: 'small' }, 'Fuentes: ', sources.map((s, i) => [i > 0 && ' · ', external(s.url, {}, s.title)])),
      a.ia ? h('p', { class: 'small dim' }, `Opinión de la IA, confianza ${a.confianza}. No es una garantía.`) : a.decision !== 'sin_datos' && h('p', { class: 'small dim' }, 'Cálculo automático con los precios de hoy.'),
      h('button', { class: 'btn thin', style: 'justify-self:start;margin-top:6px', onclick: ask }, a.ia ? 'Preguntar otra vez' : 'Preguntar a la IA')].filter(Boolean));
  };
  const before = ruleAdvice(sig);
  const ask = async () => {
    box.replaceChildren(waiting('Mirando precios y noticias…'));
    try { const a = await advise(v, sig); paint(a, a.sources); } catch (e) { paint(before); toast(e.message); }
  };
  paint(before);
  return box;
}

function chart(v, b) {
  if (!b.cm && !Object.values(b.hist).flat().length) return h('p', { class: 'panel dim' }, b.raw ? 'Cardmarket no tiene precios de este artículo.' : 'Cada vez que busques el precio de esta nota se guardará aquí, y verás cómo cambia.');
  return priceChart({ market: { cardmarket: b.cm }, history: b.hist, sales: null });
}

function sites(v, b) {
  const all = [...b.offers, ...(b.cmOffer ? [b.cmOffer] : [])].sort((x, y) => (x.stock === 'no') - (y.stock === 'no') || (x.currency !== 'EUR') - (y.currency !== 'EUR') || x.total - y.total);
  const row = (o) => external(o.url, {}, h('span', { class: 'grow' }, h('span', { class: 'title' }, o.source), h('span', { class: 'small dim sub' }, [o.shipping ? 'envío incluido' : o.shipping === 0 ? 'envío gratis' : 'envío aparte', o.doubts.length ? `sin confirmar ${list(o.doubts)}` : null].filter(Boolean).join(' · ')),
    o.stock !== '?' && h('span', { class: `pill ${o.stock === 'si' ? 'good' : 'bad'}`, style: 'margin-top:4px' }, o.stock === 'si' ? 'Hay stock' : 'Agotado')), h('span', { class: 'price' }, money(o.total, o.currency)));
  return h('div', {}, all.length ? h('div', { class: 'list' }, all.map(row)) : h('p', { class: 'panel dim' }, 'Pulsa «Buscar el más barato ahora» y aparecerán aquí las tiendas.'),
    h('p', { style: 'margin-top:12px' }, external(v.ebayUrl, { class: 'btn wide' }, 'Ver en eBay por precio')));
}

function references(v, b) {
  const cm = v.cm, s = b.fresh?.sale;
  const rows = [
    s && [h('span', {}, 'Última venta encontrada. ', external(s.url, {}, 'Fuente'), s.detail && h('span', { class: 'small dim', style: 'display:block' }, s.detail)), money(s.price, s.currency)],
    !b.raw && cm?.trend && ['La misma carta sin gradear', money(cm.trend)],
    b.raw && cm?.trend && ['Cardmarket, tendencia', money(cm.trend)], b.raw && cm?.low && ['Cardmarket, mínimo', money(cm.low)], b.raw && cm?.avg30 && ['Cardmarket, media de 30 días', money(cm.avg30)],
    b.raw && cm?.reverse?.trend && ['Versión reverse holo, tendencia', money(cm.reverse.trend)],
  ].filter(Boolean);
  return rows.length ? h('div', {}, h('h2', {}, 'Referencias'), h('div', { class: 'panel' }, h('table', {}, h('tbody', {}, rows.map(([a, c]) => h('tr', {}, h('td', {}, a), h('td', {}, c))))))) : null;
}

function watchBox(v, w, reload) {
  const input = h('input', { class: 'field', id: 'target', inputmode: 'decimal', placeholder: 'Opcional', value: w?.target != null ? String(w.target).replace('.', ',') : '' });
  const save = async () => {
    const t = input.value.trim().replace(',', '.'), target = t === '' ? null : Number(t);
    if (target !== null && !(target > 0 && target < 1e7)) { toast('Ese precio no es válido'); return; }
    try {
      await saved.set('avisos', v.key, { key: v.key, kind: v.kind, name: v.name, en: v.en, detail: v.kind === 'card' ? `${v.setName} · ${v.number}` : 'Producto sellado', lang: v.lang, grade: v.grade, cardmarket: v.grade && v.grade !== 'RAW' ? null : v.id, target, url: null, stock: w?.stock || '?', price: v.cm?.low ?? null, currency: 'EUR', checkedAt: w?.checkedAt || null, at: w?.at || new Date().toISOString() });
      toast('Siguiendo'); reload();
    } catch (e) { toast(e.message); }
  };
  return h('details', { class: 'panel' }, h('summary', { style: 'font-weight:650;min-height:28px' }, w ? 'Lo estás siguiendo' : 'Avísame de restock o bajada'),
    h('div', { class: 'stack', style: 'margin-top:12px' }, h('label', { class: 'lab' }, 'Avisar si baja de (€)', input),
      h('p', { class: 'small dim' }, 'Se comprueba una vez al día y el aviso llega por la app de Claude.'),
      h('button', { class: 'btn main wide', onclick: save }, w ? 'Guardar' : 'Seguir'),
      w && h('button', { class: 'btn wide', onclick: async () => { try { await saved.del('avisos', v.key); reload(); } catch (e) { toast(e.message); } } }, 'Dejar de seguir')));
}
