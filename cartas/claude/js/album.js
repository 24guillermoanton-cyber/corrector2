import { candidates, catalog, deletePhoto, listSets, photoUrl, saved, uploadPhoto } from './datos.js';
import { identify } from './ia.js';
import { LANGS } from './items.js';
import { ask, askPhoto, empty, errorBox, face, h, itemHref, langPref, langSelect, modal, nav, shrink, spinner, toast, topBar, waiting } from './ui.js';

const percent = (have, total) => (total ? Math.round((have / total) * 100) : 0);
const idOf = (lang, id) => `${lang}:${id}`;
/** Sube la foto, la apunta en el hueco y borra la que hubiera antes. */
async function save(lang, c, file) {
  const old = await saved.get('album', idOf(lang, c.id));
  const photo = await uploadPhoto(await shrink(file, 1100, 0.85));
  try { await saved.set('album', idOf(lang, c.id), { lang, cardId: c.id, setId: c.set.id, name: c.name, number: c.number, photo, at: new Date().toISOString() }); } catch (e) { await deletePhoto(photo); throw e; }
  if (old?.photo) await deletePhoto(old.photo);
}

export async function albumView(root) {
  const list = h('div', {}, spinner());
  root.replaceChildren(topBar('Álbum'), h('div', { class: 'stack' }, h('button', { class: 'btn main wide', onclick: photoFlow }, 'Añadir carta con foto'), h('button', { class: 'btn wide', onclick: pickSet }, 'Elegir colección'), list));
  const mine = (await saved.list('album')).sort((a, b) => String(b.at).localeCompare(String(a.at)));
  const groups = new Map();
  for (const c of mine) { const k = `${c.lang}/${c.setId}`; if (!groups.has(k)) groups.set(k, { lang: c.lang, setId: c.setId, cover: c.photo, have: 0 }); groups.get(k).have++; }
  const albums = await Promise.all([...groups.values()].map(async (a) => { const s = (await catalog(a.lang)).sets.get(a.setId); return { ...a, name: s?.name || a.setId, total: s?.cards.length || 0 }; }));
  list.replaceChildren(albums.length ? h('div', { class: 'list' }, albums.map((a) => h('a', { href: `#/album/${a.lang}/${encodeURIComponent(a.setId)}` }, h('img', { src: photoUrl(a.cover), alt: '' }),
    h('span', { class: 'grow' }, h('span', { class: 'title' }, a.name), h('span', { class: 'small dim', style: 'display:block;margin-bottom:6px' }, `${LANGS[a.lang]} · ${a.have} de ${a.total}`), h('span', { class: 'bar', style: 'display:block' }, h('i', { style: `width:${percent(a.have, a.total)}%` }))), h('span', { class: 'price' }, `${percent(a.have, a.total)}%`))))
    : empty('Tu álbum está vacío', 'Elige una colección y ve llenando los huecos con fotos de tus propias cartas.'));
}

async function photoFlow() {
  const f = await askPhoto(); if (!f) return;
  const wait = modal('Reconociendo la carta', () => waiting('Leyendo el nombre y el número…'));
  try {
    const id = await identify(await shrink(f, 1600, 0.9)); const found = await candidates(id);
    wait.close();
    if (!found.length) { toast(`He leído «${id.nombre} ${id.numero}», pero no está en el catálogo. Añádela desde su colección.`); return; }
    modal('¿Cuál es?', (close) => h('div', { class: 'list' }, found.map((c) => h('button', { onclick: async (e) => {
      e.currentTarget.disabled = true;
      try { await save(c.lang, c, f); close(); toast(`${c.name} añadida`); nav.go(`#/album/${c.lang}/${encodeURIComponent(c.set.id)}`); } catch (err) { close(); toast(err.message); }
    } }, h('span', { class: 'grow' }, h('span', { class: 'title' }, c.name), h('span', { class: 'small dim sub' }, `${c.set.name} · ${c.number}`))))));
  } catch (e) { wait.close(); toast(e.message); }
}

function pickSet() {
  modal('Elegir colección', (close) => {
    const box = h('div', {}, spinner()); let sets = [];
    const input = h('input', { class: 'field', type: 'search', id: 'filtro', placeholder: 'Filtrar por nombre', 'aria-label': 'Filtrar colecciones', oninput: () => draw() });
    const draw = () => { const q = input.value.trim().toLowerCase(); const l = sets.filter((s) => s.name.toLowerCase().includes(q)); box.replaceChildren(l.length ? h('div', { class: 'list' }, l.map((s) => h('a', { href: `#/album/${langPref.get()}/${encodeURIComponent(s.id)}`, onclick: () => queueMicrotask(close) }, h('span', { class: 'grow title' }, s.name), h('span', { class: 'small dim' }, `${s.cards.length} cartas`)))) : empty('Sin colecciones', 'Prueba con otro nombre u otro idioma.')); };
    const load = async () => { box.replaceChildren(spinner()); try { sets = await listSets(langPref.get()); draw(); } catch (e) { box.replaceChildren(errorBox(e, load)); } };
    load();
    return [langSelect(langPref.get(), (l) => { langPref.set(l); load(); }), input, box];
  });
}

export async function setView(root, lang, setId) {
  const box = h('div', {}, spinner());
  root.replaceChildren(topBar('', '#/album'), box);
  let only = 'all';
  const load = async () => {
    const s = (await catalog(lang)).sets.get(setId);
    if (!s) { box.replaceChildren(empty('No se encuentra esa colección', 'Elige otra desde el álbum.')); return; }
    const own = new Map((await saved.list('album')).filter((c) => c.lang === lang && c.setId === setId).map((c) => [c.cardId, c]));
    const grid = h('div', { class: 'cards' });
    const shoot = async (c) => { const f = await askPhoto(); if (!f) return; box.classList.add('busy'); try { await save(lang, c, f); toast(`${c.name} añadida`); await load(); } catch (e) { toast(e.message); } box.classList.remove('busy'); };
    const owned = (c, m) => modal(c.name, (close) => [h('div', { class: 'face' }, h('img', { src: photoUrl(m.photo), alt: `Tu foto de ${c.name}` })), h('a', { class: 'btn main wide', href: itemHref(`card:${lang}:${c.id}:RAW`), onclick: () => queueMicrotask(close) }, 'Ver precio'),
      h('div', { class: 'row' }, h('button', { class: 'btn thin grow', onclick: () => { close(); shoot(c); } }, 'Repetir foto'), h('button', { class: 'btn thin grow', onclick: async () => { close(); if (!await ask('Quitar del álbum', `Se borrará tu foto de ${c.name}.`, 'Quitar')) return; try { await saved.del('album', idOf(lang, c.id)); await deletePhoto(m.photo); await load(); } catch (e) { toast(e.message); } } }, 'Quitar'))]);
    const draw = () => grid.replaceChildren(...s.cards.filter((c) => only === 'all' || (only === 'mine') === own.has(c.id)).map((c) => { const m = own.get(c.id); return m
      ? h('button', { onclick: () => owned(c, m) }, face(photoUrl(m.photo), c.name), h('b', {}, c.name), h('div', { class: 'dim' }, `N.º ${c.number}`))
      : h('button', { 'aria-label': `Añadir foto de ${c.name}, número ${c.number}`, onclick: () => shoot(c) }, h('span', { class: 'face todo' }, h('span', { class: 'n' }, c.number)), h('span', { class: 'dim' }, c.name)); }));
    const chips = h('div', { class: 'chips' }, [['all', 'Todas'], ['mine', 'Las que tengo'], ['todo', 'Me faltan']].map(([k, n]) => h('button', { class: 'chip', 'aria-pressed': String(k === only), onclick: (e) => { only = k; for (const x of chips.children) x.setAttribute('aria-pressed', String(x === e.currentTarget)); draw(); } }, n)));
    draw();
    box.replaceChildren(h('h1', {}, s.name), h('p', { class: 'dim', style: 'margin:6px 0 10px' }, `${LANGS[lang]} · ${own.size} de ${s.cards.length} cartas`), h('div', { class: 'bar' }, h('i', { style: `width:${percent(own.size, s.cards.length)}%` })), chips, grid);
  };
  await load();
}
