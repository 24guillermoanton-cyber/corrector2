import { api, app, askPhoto, empty, errorBox, face, h, icon, itemHref, langPref, langSelect, money, shrink, spinner, toast, topBar } from './ui.js';
import { storeForm, storeRow } from './item.js';

const mem = { cards: '', sealed: '', type: '' };
const TYPES = { '': 'Todo', etb: 'ETB', upc: 'Ultra premium', sobre: 'Sobres', display: 'Cajas de sobres', caja: 'Colecciones', tin: 'Latas', blister: 'Blísters', mazo: 'Mazos' };

/** Buscador con espera entre teclas; ignora respuestas que llegan tarde. */
function searcher(box, run) {
  let timer, turn = 0;
  const go = async () => {
    const mine = ++turn; box.classList.add('busy');
    try { const el = await run(); if (mine === turn) box.replaceChildren(...[].concat(el).filter(Boolean)); } catch (e) { if (mine === turn) box.replaceChildren(errorBox(e, go)); }
    if (mine === turn) box.classList.remove('busy');
  };
  return { go, later: () => { clearTimeout(timer); timer = setTimeout(go, 350); } };
}

export async function cardsView(root, params) {
  if (params.get('lang') && app.meta.langs[params.get('lang')]) langPref.set(params.get('lang'));
  const box = h('div', { style: 'margin-top:18px' }, spinner());
  const run = async () => {
    if (mem.cards.trim().length < 2) return following('card', 'Busca una carta', 'Escribe el nombre y, si lo sabes, el número: «Charizard 199». También puedes hacerle una foto.');
    const found = await api(`/cards?${new URLSearchParams({ lang: langPref.get(), q: mem.cards })}`);
    if (!found.length) return empty('Sin resultados', `Prueba solo con el nombre, tal como aparece en la carta en ${app.meta.langs[langPref.get()].toLowerCase()}.`);
    return h('div', { class: 'cards' }, found.map((c) => h('a', { href: itemHref(`card:${c.lang}:${c.id}:RAW`) }, face(c.image, c.name), h('b', {}, c.name), h('div', { class: 'dim' }, `N.º ${c.number}`))));
  };
  const s = searcher(box, run);
  const input = h('input', { class: 'field grow', type: 'search', name: 'q', placeholder: 'Nombre y número', value: mem.cards, enterkeyhint: 'search', autocomplete: 'off', 'aria-label': 'Buscar carta', oninput: (e) => { mem.cards = e.target.value; s.later(); } });
  const cam = h('button', { class: 'icon-btn', 'aria-label': 'Buscar con una foto', onclick: async () => {
    const f = await askPhoto(); if (!f) return;
    box.replaceChildren(spinner());
    try {
      const { id, candidates } = await api('/identify', { method: 'POST', body: { photo: await shrink(f, 1400, 0.85) } });
      if (candidates.length === 1) { location.hash = itemHref(`card:${candidates[0].lang}:${candidates[0].id}:RAW`); return; }
      box.replaceChildren(candidates.length ? h('div', {}, h('p', { class: 'dim', style: 'margin-bottom:12px' }, `Parece ${id.nombre}. Elige la tuya:`), h('div', { class: 'cards' }, candidates.map((c) => h('a', { href: itemHref(`card:${c.lang}:${c.id}:RAW`) }, face(c.image, c.name), h('b', {}, c.name), h('div', { class: 'dim' }, `N.º ${c.number}`)))))
        : empty('No está en el catálogo', `He leído «${id.nombre} ${id.numero}», pero no la encuentro. Prueba a escribir el nombre.`));
    } catch (e) { box.replaceChildren(errorBox(e)); }
  } }, icon('cam'));
  root.replaceChildren(topBar('Cartas'), h('div', { class: 'row' }, input, cam), h('div', { style: 'margin-top:12px' }, langSelect(langPref.get(), (l) => { langPref.set(l); s.go(); }, 'Idioma de la carta')), box);
  await s.go();
}

async function following(kind, title, text) {
  const list = (await api('/watches')).filter((w) => w.key.startsWith(`${kind}:`));
  if (!list.length) return empty(title, text);
  return [h('h2', { style: 'margin-top:4px' }, 'Siguiendo'), h('div', { class: 'list' }, list.map((w) => {
    const [, lang, , grade] = w.key.split(':');
    return h('a', { href: itemHref(w.key) }, kind === 'card' && (w.image ? h('img', { src: w.image, alt: '', loading: 'lazy' }) : h('span', { class: 'ph' })),
      h('span', { class: 'grow' }, h('span', { class: 'title' }, w.name), h('span', { class: 'small dim', style: 'display:block' }, [grade && (grade === 'RAW' ? 'Raw' : grade.replace('PSA', 'PSA ')), app.meta.langs[lang], w.targetPrice && `aviso a ${money(w.targetPrice)}`].filter(Boolean).join(' · ')), kind === 'sealed' && w.inStock != null && h('span', { class: `pill ${w.inStock ? 'good' : 'bad'}` }, w.inStock ? 'Hay stock' : 'Sin stock')),
      h('span', { class: 'price' }, money(w.lastPrice)));
  }))];
}

export async function sealedView(root) {
  const box = h('div', {}, spinner());
  const s = searcher(box, async () => {
    if (mem.sealed.trim().length < 2 && !mem.type) {
      const [follow, links] = await Promise.all([following('sealed', 'Busca un producto', 'Los nombres del catálogo están en inglés: «Prismatic Evolutions ETB», «151 ultra premium».'), api('/stores')]);
      const loose = links.filter((l) => !l.itemKey);
      return [follow, h('h2', {}, 'Vigilar una página'), h('div', { class: 'stack' }, h('p', { class: 'small dim' }, 'Pega el enlace de un producto agotado en cualquier tienda y te aviso cuando vuelva.'), storeForm(null, s.go), loose.length > 0 && h('div', { class: 'list' }, loose.map((l) => storeRow(l, s.go))))].flat();
    }
    const found = await api(`/sealed?${new URLSearchParams({ q: mem.sealed, type: mem.type })}`);
    if (!found.length) return empty('Sin resultados', 'Prueba con el nombre de la expansión en inglés.');
    return h('div', { class: 'list' }, found.map((p) => h('a', { href: itemHref(`sealed:${langPref.get()}:${p.id}`) }, h('span', { class: 'grow' }, h('span', { class: 'title' }, p.name), h('span', { class: 'small dim', style: 'display:block' }, TYPES[p.type] || p.category)), h('span', { class: 'price' }, money(p.price)))));
  });
  const input = h('input', { class: 'field', type: 'search', name: 'q', placeholder: 'ETB, sobres, ultra premium…', value: mem.sealed, enterkeyhint: 'search', autocomplete: 'off', 'aria-label': 'Buscar producto sellado', oninput: (e) => { mem.sealed = e.target.value; s.later(); } });
  const chips = h('div', { class: 'chips' }, Object.entries(TYPES).map(([k, name]) => h('button', { class: 'chip', 'aria-pressed': String(k === mem.type), onclick: (e) => { mem.type = k; for (const c of chips.children) c.setAttribute('aria-pressed', String(c === e.currentTarget)); s.go(); } }, name)));
  root.replaceChildren(topBar('Sellado'), input, chips, box);
  await s.go();
}
