import { api, app, askPhoto, empty, errorBox, face, h, langPref, langSelect, modal, shrink, spinner, toast, topBar } from './ui.js';

const percent = (have, total) => (total ? Math.round((have / total) * 100) : 0);
const save = async (lang, cardId, file) => api('/album', { method: 'POST', body: { lang, cardId, photo: await shrink(file, 1100, 0.85) } });

export async function albumView(root) {
  const list = h('div', {}, spinner());
  const add = h('button', { class: 'btn main wide', onclick: () => photoFlow(root) }, 'Añadir carta con foto');
  root.replaceChildren(topBar('Álbum'), h('div', { class: 'stack' }, app.meta.services.claude && add, h('button', { class: 'btn wide', onclick: pickSet }, 'Elegir colección'), list));
  const albums = await api('/album');
  list.replaceChildren(albums.length ? h('div', { class: 'list' }, albums.map((a) => h('a', { href: `#/album/${a.lang}/${encodeURIComponent(a.setId)}` }, h('img', { src: `/api/album-photo/${a.cover}`, alt: '' }),
    h('span', { class: 'grow' }, h('span', { class: 'title' }, a.name), h('span', { class: 'small dim', style: 'display:block;margin-bottom:6px' }, `${app.meta.langs[a.lang]} · ${a.have}${a.total ? ` de ${a.total}` : ''}`), h('span', { class: 'bar', style: 'display:block' }, h('i', { style: `width:${percent(a.have, a.total)}%` }))), h('span', { class: 'price' }, `${percent(a.have, a.total)}%`))))
    : empty('Tu álbum está vacío', 'Elige una colección y ve llenando los huecos con fotos de tus propias cartas.'));
}

async function photoFlow(root) {
  const f = await askPhoto(); if (!f) return;
  const wait = modal('Reconociendo la carta', () => spinner());
  try {
    const { id, candidates } = await api('/identify', { method: 'POST', body: { photo: await shrink(f, 1400, 0.85) } });
    wait.close();
    if (!candidates.length) { toast(`He leído «${id.nombre} ${id.numero}», pero no está en el catálogo. Añádela desde su colección.`); return; }
    modal('¿Es esta?', (close) => h('div', { class: 'cards' }, candidates.slice(0, 9).map((c) => h('button', { onclick: async (e) => {
      e.currentTarget.disabled = true;
      try { const r = await save(c.lang, c.id, f); close(); toast(`${r.name} añadida`); location.hash = `#/album/${r.lang}/${encodeURIComponent(r.setId)}`; } catch (err) { close(); toast(err.message); }
    } }, face(c.image, c.name), h('b', {}, c.name), h('div', { class: 'dim' }, `N.º ${c.number}`)))));
  } catch (e) { wait.close(); toast(e.message); }
}

function pickSet() {
  modal('Elegir colección', (close) => {
    const box = h('div', {}, spinner()); let sets = [];
    const input = h('input', { class: 'field', type: 'search', placeholder: 'Filtrar por nombre', 'aria-label': 'Filtrar colecciones', oninput: () => draw() });
    const draw = () => { const q = input.value.trim().toLowerCase(); const l = sets.filter((s) => s.name.toLowerCase().includes(q)); box.replaceChildren(l.length ? h('div', { class: 'list' }, l.map((s) => h('a', { href: `#/album/${langPref.get()}/${encodeURIComponent(s.id)}`, onclick: close }, h('span', { class: 'grow title' }, s.name), h('span', { class: 'small dim' }, `${s.total} cartas`)))) : empty('Sin colecciones', 'Prueba con otro nombre u otro idioma.')); };
    const load = async () => { box.replaceChildren(spinner()); try { sets = await api(`/sets?lang=${langPref.get()}`); draw(); } catch (e) { box.replaceChildren(errorBox(e, load)); } };
    load();
    return [langSelect(langPref.get(), (l) => { langPref.set(l); load(); }), input, box];
  });
}

export async function setView(root, lang, setId) {
  const box = h('div', {}, spinner());
  root.replaceChildren(topBar('', '#/album'), box);
  let only = 'all';
  const load = async () => {
    const s = await api(`/album/${lang}/${encodeURIComponent(setId)}`);
    const grid = h('div', { class: 'cards' });
    const draw = () => grid.replaceChildren(...s.cards.filter((c) => only === 'all' || (only === 'mine') === Boolean(c.photoId)).map((c) => (c.photoId
      ? h('button', { onclick: () => owned(c, load) }, face(`/api/album-photo/${c.photoId}?${s.stamp}`, c.name), h('b', {}, c.name), h('div', { class: 'dim' }, `N.º ${c.number}`))
      : h('button', { 'aria-label': `Añadir foto de ${c.name}, número ${c.number}`, onclick: () => shoot(c) }, h('span', { class: 'face todo' }, c.image && h('img', { src: c.image, alt: '', loading: 'lazy', onerror: (e) => e.target.remove() }), h('span', { class: 'n' }, c.number)), h('span', { class: 'dim' }, c.name)))));
    const shoot = async (c) => { const f = await askPhoto(); if (!f) return; box.classList.add('busy'); try { await save(lang, c.id, f); toast(`${c.name} añadida`); await load(); } catch (e) { toast(e.message); } box.classList.remove('busy'); };
    s.stamp = Date.now(); s.shoot = shoot;
    const chips = h('div', { class: 'chips' }, [['all', 'Todas'], ['mine', 'Las que tengo'], ['todo', 'Me faltan']].map(([k, n]) => h('button', { class: 'chip', 'aria-pressed': String(k === only), onclick: (e) => { only = k; for (const x of chips.children) x.setAttribute('aria-pressed', String(x === e.currentTarget)); draw(); } }, n)));
    draw();
    box.replaceChildren(h('h1', {}, s.name), h('p', { class: 'dim', style: 'margin:6px 0 10px' }, `${app.meta.langs[lang]} · ${s.have} de ${s.cards.length} cartas`), h('div', { class: 'bar' }, h('i', { style: `width:${percent(s.have, s.cards.length)}%` })), chips, grid);
    function owned(c, reload) {
      modal(c.name, (close) => [h('div', { class: 'face' }, h('img', { src: `/api/album-photo/${c.photoId}?${s.stamp}`, alt: `Tu foto de ${c.name}` })), h('a', { class: 'btn main wide', href: `#/item/${encodeURIComponent(`card:${lang}:${c.id}:RAW`)}`, onclick: close }, 'Ver precio'),
        h('div', { class: 'row' }, h('button', { class: 'btn thin grow', onclick: () => { close(); shoot(c); } }, 'Repetir foto'), h('button', { class: 'btn thin grow', onclick: async () => { if (!confirm('¿Quitar esta foto del álbum?')) return; try { await api(`/album-photo/${c.photoId}`, { method: 'DELETE' }); close(); await reload(); } catch (e) { toast(e.message); } } }, 'Quitar'))]);
    }
  };
  await load();
}
