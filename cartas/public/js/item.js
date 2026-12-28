import { priceChart } from './chart.js';
import { ago, api, app, errorBox, external, face, gradeName, h, icon, itemHref, langSelect, money, spinner, toast, topBar } from './ui.js';
import { enablePush, pushState } from './alerts.js';

const parts = (key) => key.split(':');
const withLang = (key, lang) => { const p = parts(key); p[1] = lang; return p.join(':'); };
const go = (key) => { location.replace(itemHref(key)); };

export async function itemView(root, key) {
  const [kind, lang, ref, grade] = parts(key);
  const back = kind === 'card' ? '#/cartas' : '#/sellado';
  const body = h('div', {}, spinner());
  root.replaceChildren(topBar('', back), body);
  const selectors = h('div', { class: 'row' },
    kind === 'card' && h('label', { class: 'lab grow' }, 'Estado', h('select', { onchange: (e) => go(`card:${lang}:${ref}:${e.target.value}`) }, app.meta.grades.map((g) => h('option', { value: g, selected: g === grade }, gradeName(g))))),
    langSelect(lang, (l) => go(withLang(key, l))));

  const load = async (quiet) => {
    if (quiet) body.classList.add('busy');
    try {
      const v = await api(`/items/${encodeURIComponent(key)}`);
      if (!body.isConnected) return;
      body.replaceChildren(...draw(v, selectors, () => load(true)));
    } catch (e) {
      if (quiet) toast(e.message);
      else body.replaceChildren(selectors, h('div', { style: 'height:14px' }), e.status === 404 && kind === 'card'
        ? empty404(lang) : errorBox(e, () => { body.replaceChildren(spinner()); load(); }));
    } finally { body.classList.remove('busy'); }
  };
  await load();
  return () => load(true); // el refresco de cada 5 minutos
}

const empty404 = (lang) => h('div', { class: 'note stack' }, h('p', {}, `Esta edición no existe en ${app.meta.langs[lang].toLowerCase()} en el catálogo. Las cartas asiáticas tienen colecciones y números propios.`),
  h('a', { class: 'btn thin', href: `#/cartas?lang=${lang}` }, `Buscar en ${app.meta.langs[lang].toLowerCase()}`));

function draw(v, selectors, reload) {
  const b = v.best, cm = v.market.cardmarket;
  const ebayOff = !app.meta.services.ebay;
  const img = v.image || (v.kind === 'sealed' ? v.offers.find((o) => o.image)?.image : null);
  const graded = v.grade && v.grade !== 'RAW';
  const price = h('div', {},
    h('p', { class: 'small dim' }, b ? 'Compra desde' : cm?.trend ? 'Valor de mercado' : v.sales?.price ? 'Se vende por' : 'Precio de compra'),
    h('p', { class: 'big' }, b ? money(b.total) : cm?.trend ? money(cm.trend) : v.sales?.price ? money(v.sales.price, 'USD') : 'Sin ofertas'),
    b && h('p', { class: 'small' }, `En ${b.source}`, b.shipping ? `, con ${money(b.shipping)} de envío` : b.shipping === 0 ? ', envío gratis' : ', envío aparte'),
    v.inStock != null && h('p', { style: 'margin-top:8px' }, h('span', { class: `pill ${v.inStock ? 'good' : 'bad'}` }, v.inStock ? 'Hay stock' : 'Sin stock')));
  const href = b?.url || v.cardmarketUrl;

  return [
    h('section', { class: `hero ${img ? '' : 'solo'}` }, img && face(img, v.name), price),
    h('div', { style: 'margin:14px 0 4px' }, h('h3', {}, v.name), h('p', { class: 'small dim' }, v.kind === 'card' ? [v.setName, v.setTotal ? `${v.number}/${v.setTotal}` : v.number, v.rarity].filter(Boolean).join(' · ') : v.category)),
    h('div', { class: 'stack', style: 'margin-top:12px' },
      external(href, { class: 'btn main wide' }, b ? `Comprar en ${b.source}` : 'Ver en Cardmarket'),
      b?.doubts?.length > 0 && h('p', { class: 'note' }, `${b.source === 'Cardmarket' ? 'Es el mínimo de Cardmarket' : 'El anuncio no aclara'}: comprueba ${list(b.doubts)} antes de pagar.`),
      v.cheaperDoubt && h('p', { class: 'note' }, `Hay algo más barato, ${money(v.cheaperDoubt.total)} en ${v.cheaperDoubt.source}, pero sin confirmar ${list(v.cheaperDoubt.doubts)}. `, external(v.cheaperDoubt.url, {}, 'Verlo')),
      !b && graded && h('p', { class: 'note' }, ebayOff ? 'Los precios de cartas PSA salen de eBay. Falta añadir su clave en el servidor.' : 'Ahora mismo no hay ningún anuncio fiable con esta nota e idioma.'),
      selectors, watchBox(v, reload)),
    h('h2', {}, '¿Compro o espero?'), advice(v.key),
    h('h2', {}, 'Evolución del precio'), priceChart(v),
    h('h2', {}, 'Dónde está más barato'), sites(v),
    v.kind === 'sealed' && stores(v, reload),
    market(v),
    h('p', { class: 'small dim', style: 'margin-top:22px' }, `Consultado ${ago(v.updatedAt)}. Se actualiza cada 5 minutos.`),
    h('p', { class: 'small dim' }, v.sources.map((s) => `${s.name}: ${s.note[0].toLowerCase()}${s.note.slice(1)}${s.at ? `, del ${new Date(s.at).toLocaleDateString('es-ES')}` : ''}`).join(' · ')),
  ].filter(Boolean);
}
const ART = { idioma: 'el idioma', estado: 'el estado', expansión: 'la expansión' };
const list = (d) => d.map((x) => ART[x] || x).join(' y ');

function advice(key) {
  const box = h('div', { class: 'panel advice' }, h('p', { class: 'dim' }, 'Analizando el precio…'));
  api(`/items/${encodeURIComponent(key)}/advice`).then((a) => {
    box.classList.add(a.decision);
    box.replaceChildren(...[h('h3', {}, a.titulo), h('p', {}, a.motivo),
      a.precio_objetivo && h('p', {}, 'Buen precio para comprar: ', h('b', { class: 'num' }, money(a.precio_objetivo))),
      h('p', { class: 'small dim' }, a.ia ? `Opinión de la IA, confianza ${a.confianza}. No es una garantía.` : a.decision === 'sin_datos' ? '' : 'Cálculo automático, sin IA.', a.aviso ? ` ${a.aviso}.` : '')].filter(Boolean));
  }).catch((e) => box.replaceChildren(h('p', { class: 'dim' }, e.message)));
  return box;
}

function sites(v) {
  if (!v.sites.length) return h('p', { class: 'panel dim' }, 'Ningún sitio consultado lo tiene ahora mismo.');
  const row = (o, big) => external(o.url, {}, h('span', { class: 'grow' }, h('span', { class: big ? 'title' : 'small clamp' }, big ? o.source : o.title), h('span', { class: 'small dim', style: 'display:block' }, [big ? null : o.seller, o.condition, o.country, o.doubts?.length ? `sin confirmar ${list(o.doubts)}` : null].filter(Boolean).join(' · '))), h('span', { class: 'price' }, money(o.total)));
  return h('div', {}, h('div', { class: 'list' }, v.sites.map((o) => row(o, true))),
    v.offers.length > 1 && h('details', {}, h('summary', { class: 'link' }, `Ver los ${v.offers.length} anuncios más baratos de eBay`), h('div', { class: 'list' }, v.offers.map((o) => row(o)))));
}

function market(v) {
  const cm = v.market.cardmarket, tp = v.market.tcgplayer, raw = v.market.rawReference;
  const rows = [
    v.sales?.price && [`Ventas cerradas${v.sales.count ? ` (${v.sales.count})` : ''}, EE. UU.`, money(v.sales.price, 'USD')],
    raw && ['La misma carta sin gradear', money(raw)],
    cm?.trend && ['Cardmarket, tendencia', money(cm.trend)], cm?.low && ['Cardmarket, mínimo', money(cm.low)],
    ...(tp?.variants || []).map((x) => [`TCGplayer, ${x.name.replace(/-/g, ' ')}`, money(x.market, tp.currency)]),
  ].filter(Boolean);
  if (!rows.length) return null;
  return h('div', {}, h('h2', {}, 'Referencias'), h('div', { class: 'panel' }, h('table', {}, h('tbody', {}, rows.map(([a, b]) => h('tr', {}, h('td', {}, a), h('td', {}, b))))),
    h('p', { style: 'margin-top:8px' }, external(v.cardmarketUrl, { class: 'small' }, 'Abrir en Cardmarket'))));
}

export const stockPill = (s) => h('span', { class: `pill ${{ in: 'good', out: 'bad' }[s] || ''}` }, { in: 'Hay stock', out: 'Agotado' }[s] || 'No se puede leer');
export function storeRow(s, reload) {
  return h('div', {}, h('span', { class: 'grow' }, external(s.url, { class: 'title' }, s.store), h('span', { class: 'small dim clamp' }, s.error || s.title), h('span', { style: 'display:block;margin-top:4px' }, stockPill(s.stock), s.checkedAt && h('span', { class: 'small dim' }, ` ${ago(s.checkedAt)}`))),
    s.price && h('span', { class: 'price' }, money(s.price, /^[A-Z]{3}$/.test(s.currency) ? s.currency : 'EUR')),
    h('button', { class: 'icon-btn', 'aria-label': `Dejar de vigilar ${s.store}`, onclick: async () => { try { await api(`/stores/${s.id}`, { method: 'DELETE' }); reload(); } catch (e) { toast(e.message); } } }, icon('x')));
}
export function storeForm(itemKey, reload) {
  const input = h('input', { class: 'field', type: 'url', name: 'url', inputmode: 'url', placeholder: 'https://tienda.com/producto', required: true, 'aria-label': 'Enlace del producto' });
  const btn = h('button', { class: 'btn thin' }, 'Vigilar');
  return h('form', { class: 'row', onsubmit: async (e) => {
    e.preventDefault(); btn.disabled = true; btn.textContent = 'Leyendo…';
    try {
      const s = await api('/stores', { method: 'POST', body: { url: input.value, itemKey } });
      toast(s.error ? `Guardado, pero ${s.error[0].toLowerCase()}${s.error.slice(1)}` : 'Vigilando esta página cada 5 minutos'); input.value = ''; reload();
    } catch (err) { toast(err.message); }
    btn.disabled = false; btn.textContent = 'Vigilar';
  } }, input, btn);
}

function stores(v, reload) {
  const found = h('div');
  const btn = app.meta.services.claude && h('button', { class: 'btn wide', onclick: async () => {
    btn.disabled = true; btn.textContent = 'Buscando tiendas…'; found.replaceChildren(spinner());
    try {
      const have = new Set(v.stores.map((s) => s.url));
      const res = (await api(`/items/${encodeURIComponent(v.key)}/find-stores`, { method: 'POST', body: {} })).filter((r) => !have.has(r.url));
      found.replaceChildren(res.length ? h('div', { class: 'list' }, res.map((r) => h('div', {}, h('span', { class: 'grow' }, external(r.url, { class: 'title' }, r.store), h('span', { class: 'small dim clamp' }, r.title), stockPill(r.stock)), h('span', { class: 'price' }, money(r.price, r.currency || 'EUR')),
        h('button', { class: 'btn thin', onclick: async (e) => { e.target.disabled = true; try { await api('/stores', { method: 'POST', body: { url: r.url, itemKey: v.key } }); e.target.textContent = 'Vigilada'; } catch (err) { toast(err.message); e.target.disabled = false; } } }, 'Vigilar')))) : h('p', { class: 'panel dim' }, 'No he encontrado tiendas cuyo precio y stock se puedan leer. Puedes pegar un enlace tú.'));
    } catch (e) { found.replaceChildren(errorBox(e)); }
    btn.disabled = false; btn.textContent = 'Buscar más tiendas';
  } }, 'Buscar tiendas con IA');
  return h('div', {}, h('h2', {}, 'Tiendas que vigilas'), h('div', { class: 'stack' },
    v.stores.length > 0 && h('div', { class: 'list' }, v.stores.map((s) => storeRow(s, reload))),
    h('p', { class: 'small dim' }, 'Pega el enlace del producto en cualquier tienda. Te aviso cuando pase de agotado a disponible.'),
    storeForm(v.key, reload), btn, found));
}

function watchBox(v, reload) {
  const on = Boolean(v.watch);
  const input = h('input', { class: 'field', name: 'target', inputmode: 'decimal', placeholder: 'Opcional', value: v.watch?.targetPrice != null ? String(v.watch.targetPrice).replace('.', ',') : '' });
  const save = async () => {
    try {
      await api(`/items/${encodeURIComponent(v.key)}/watch`, { method: 'PUT', body: { targetPrice: input.value.trim().replace(',', '.') } });
      if (pushState() === 'ask') await enablePush().catch((e) => toast(e.message));
      toast('Siguiendo. Te avisaré de restock y bajadas.'); reload();
    } catch (e) { toast(e.message); }
  };
  return h('details', { class: 'panel' }, h('summary', { style: 'font-weight:650;min-height:28px' }, on ? 'Lo estás siguiendo' : 'Avísame de restock o bajada'),
    h('div', { class: 'stack', style: 'margin-top:12px' }, h('label', { class: 'lab' }, 'Avisar si baja de (€)', input),
      pushState() === 'install' && h('p', { class: 'small dim' }, 'Para recibir avisos en el iPhone, primero añade la app a la pantalla de inicio: Compartir y «Añadir a pantalla de inicio».'),
      h('button', { class: 'btn main wide', onclick: save }, on ? 'Guardar' : 'Seguir'),
      on && h('button', { class: 'btn wide', onclick: async () => { try { await api(`/items/${encodeURIComponent(v.key)}/watch`, { method: 'DELETE' }); reload(); } catch (e) { toast(e.message); } } }, 'Dejar de seguir')));
}
