import { candidates, searchCards, searchSealed, saved } from './datos.js';
import { identify } from './ia.js';
import { LANGS } from './items.js';
import { askPhoto, empty, errorBox, gradeName, h, icon, itemHref, langPref, langSelect, money, nav, shrink, spinner, topBar, waiting } from './ui.js';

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
  return { go, later: () => { clearTimeout(timer); timer = setTimeout(go, 250); }, stop: () => { turn++; box.classList.remove('busy'); } };
}
export const cardRows = (cards, extra = {}) => h('div', { class: 'list' }, cards.map((c) => h('a', { href: itemHref(`card:${c.lang}:${c.id}:RAW`), ...extra }, h('span', { class: 'grow' }, h('span', { class: 'title' }, c.name), h('span', { class: 'small dim sub' }, [c.en && c.en !== c.name && c.en, c.set.name, c.set.official ? `${c.number}/${c.set.official}` : c.number].filter(Boolean).join(' · '))), h('span', { class: 'price' }, c.price ? money(c.price) : ''))));

export async function cardsView(root, params) {
  if (LANGS[params.get('lang')]) langPref.set(params.get('lang'));
  const box = h('div', { style: 'margin-top:18px' }, spinner());
  const s = searcher(box, async () => {
    if (mem.cards.trim().length < 2) return following('card', 'Busca una carta', 'Escribe el nombre y, si lo sabes, el número: «Charizard 199». También puedes hacerle una foto.');
    const found = await searchCards(langPref.get(), mem.cards);
    return found.length ? cardRows(found) : empty('Sin resultados', 'Prueba solo con el nombre, en el idioma de la carta o en inglés.');
  });
  const input = h('input', { class: 'field grow', type: 'search', id: 'q-cartas', placeholder: 'Nombre y número', value: mem.cards, enterkeyhint: 'search', autocomplete: 'off', 'aria-label': 'Buscar carta', oninput: (e) => { mem.cards = e.target.value; s.later(); } });
  const cam = h('button', { class: 'icon-btn', 'aria-label': 'Buscar con una foto', onclick: async () => {
    const f = await askPhoto(); if (!f) return;
    s.stop(); box.replaceChildren(waiting('Leyendo la carta…'));
    try {
      const id = await identify(await shrink(f, 1600, 0.9)); const found = await candidates(id);
      if (found.length === 1) { nav.go(itemHref(`card:${found[0].lang}:${found[0].id}:RAW`)); return; }
      box.replaceChildren(found.length ? h('div', {}, h('p', { class: 'dim', style: 'margin-bottom:12px' }, `Parece ${id.nombre}. Elige la tuya:`), cardRows(found)) : empty('No está en el catálogo', `He leído «${id.nombre} ${id.numero}», pero no la encuentro. Prueba a escribir el nombre.`));
    } catch (e) { box.replaceChildren(errorBox(e)); }
  } }, icon('cam'));
  root.replaceChildren(topBar('Cartas'), h('div', { class: 'row' }, input, cam), h('div', { style: 'margin-top:12px' }, langSelect(langPref.get(), (l) => { langPref.set(l); s.go(); }, 'Idioma de la carta')), box);
  await s.go();
}

async function following(kind, title, text) {
  const list = (await saved.list('avisos').catch(() => [])).filter((w) => w.kind === kind);
  if (!list.length) return empty(title, text);
  return [h('h2', { style: 'margin-top:4px' }, 'Siguiendo'), h('div', { class: 'list' }, list.map((w) => h('a', { href: itemHref(w.key) },
    h('span', { class: 'grow' }, h('span', { class: 'title' }, w.name), h('span', { class: 'small dim sub' }, [w.grade && gradeName(w.grade), LANGS[w.lang], w.target && `aviso a ${money(w.target)}`].filter(Boolean).join(' · '))), h('span', { class: 'price' }, w.price ? money(w.price, w.currency) : ''))))];
}

export async function sealedView(root) {
  const box = h('div', {}, spinner());
  const s = searcher(box, async () => {
    if (mem.sealed.trim().length < 2 && !mem.type) return [await following('sealed', 'Busca un producto', 'Los nombres del catálogo están en inglés: «Prismatic Evolutions ETB», «151 ultra premium».'), h('a', { class: 'btn wide', href: '#/avisos', style: 'margin-top:16px' }, 'Vigilar la página de una tienda')].flat();
    const found = await searchSealed(mem.sealed, mem.type);
    if (!found.length) return empty('Sin resultados', 'Prueba con el nombre de la expansión en inglés.');
    return h('div', { class: 'list' }, found.map((p) => h('a', { href: itemHref(`sealed:${langPref.get()}:${p.id}`) }, h('span', { class: 'grow' }, h('span', { class: 'title' }, p.name), h('span', { class: 'small dim sub' }, TYPES[p.type] || 'Otros')), h('span', { class: 'price' }, p.price ? money(p.price) : ''))));
  });
  const input = h('input', { class: 'field', type: 'search', id: 'q-sellado', placeholder: 'ETB, sobres, ultra premium…', value: mem.sealed, enterkeyhint: 'search', autocomplete: 'off', 'aria-label': 'Buscar producto sellado', oninput: (e) => { mem.sealed = e.target.value; s.later(); } });
  const chips = h('div', { class: 'chips' }, Object.entries(TYPES).map(([k, name]) => h('button', { class: 'chip', 'aria-pressed': String(k === mem.type), onclick: (e) => { mem.type = k; for (const c of chips.children) c.setAttribute('aria-pressed', String(c === e.currentTarget)); s.go(); } }, name)));
  root.replaceChildren(topBar('Sellado'), input, chips, box);
  await s.go();
}
