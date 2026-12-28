import { candidates, deletePhoto, getItem, newId, photoUrl, saved, uploadPhoto } from './datos.js';
import { grade, gradePrices } from './ia.js';
import { ago, ask, corners, empty, errorBox, external, face, gradeName, h, icon, itemHref, money, nav, shrink, spinner, toast, topBar, waiting } from './ui.js';

const shots = {}; // fotos elegidas: sobreviven a cambiar de pestaña
const recent = new Map(); // gradeos de esta sesión, por si no se pudieran guardar
const SLOTS = [['front', 'Frontal'], ['back', 'Reverso'], ['extra1', 'Detalle de una esquina'], ['extra2', 'Otro detalle']];

export async function gradeView(root) {
  const out = h('div', { style: 'margin-top:12px' });
  const btn = h('button', { class: 'btn main wide', disabled: !shots.front, onclick: () => run() }, 'Gradear carta');
  const slot = ([key, name], mini) => {
    const el = h('label', { class: `shot ${mini ? 'mini' : ''}` });
    const paint = () => {
      const input = h('input', { type: 'file', accept: 'image/*', 'aria-label': `Foto: ${name}`, onchange: (e) => { if (!e.target.files[0]) return; if (shots[key]) URL.revokeObjectURL(shots[key].url); shots[key] = { file: e.target.files[0], url: URL.createObjectURL(e.target.files[0]) }; paint(); btn.disabled = !shots.front; } });
      el.classList.toggle('on', Boolean(shots[key]));
      el.replaceChildren(...(shots[key] ? [h('img', { src: shots[key].url, alt: name })] : [icon('cam'), h('span', {}, name)]), input);
    };
    paint(); return el;
  };
  const grid = h('div', { class: 'shots' }, SLOTS.map((s, i) => slot(s, i > 1)));
  const past = h('div');
  root.replaceChildren(topBar('Gradear'), h('div', { class: 'stack' }, h('p', { class: 'dim' }, 'Fotografía la carta sin funda, desde arriba, sobre fondo oscuro y con luz sin reflejos. Que llene casi toda la foto.'), grid, btn), out, past);

  async function run() {
    btn.disabled = true; btn.textContent = 'Mirando esquinas, bordes y centrado…'; out.replaceChildren();
    for (const s of grid.children) if (s.classList.contains('on')) s.classList.add('scan');
    try {
      const photos = [];
      for (const [k, name] of SLOTS) {
        if (!shots[k]) continue;
        photos.push({ label: name, blob: await shrink(shots[k].file, 1700, 0.92) });
        if (k === 'front' || k === 'back') photos.push({ label: `las cuatro esquinas de la foto ${k === 'front' ? 'frontal' : 'del reverso'} ampliadas y separadas por una cruz rosa que no es de la carta`, blob: await corners(shots[k].file) });
      }
      const g = await grade(photos, Boolean(shots.back));
      const card = (await candidates(g.carta).catch(() => []))[0] || null;
      const id = newId(); const doc = { ...g, at: new Date().toISOString(), card: card && { id: card.id, lang: card.lang } };
      try { doc.photo = await uploadPhoto(await shrink(shots.front.file, 900, 0.82)); await saved.set('gradeos', id, doc); } catch (e) { toast(e.message); }
      recent.set(id, { id, ...doc, local: URL.createObjectURL(await shrink(shots.front.file, 900, 0.82)) });
      for (const k of Object.keys(shots)) { URL.revokeObjectURL(shots[k].url); delete shots[k]; }
      if (root.isConnected) nav.go(`#/gradeo/${id}`); else toast('Tu gradeo está listo');
    } catch (e) {
      out.replaceChildren(errorBox(e));
      for (const s of grid.children) s.classList.remove('scan');
      btn.disabled = false; btn.textContent = 'Gradear carta';
    }
  }

  const list = (await saved.list('gradeos')).sort((a, b) => String(b.at).localeCompare(String(a.at)));
  past.replaceChildren(h('h2', {}, 'Tus gradeos'), list.length ? h('div', { class: 'cards' }, list.map((g) => h('a', { href: `#/gradeo/${g.id}` }, face(photoUrl(g.photo), g.carta.nombre), h('b', {}, `PSA ${g.nota} estimado`), h('div', { class: 'dim' }, g.carta.nombre)))) : empty('Aún no has gradeado ninguna', 'La estimación tarda alrededor de un minuto.'));
}

export async function gradingView(root, id) {
  root.replaceChildren(topBar('', '#/gradear'), spinner());
  const g = recent.get(id) || await saved.get('gradeos', id);
  if (!g) { root.replaceChildren(topBar('', '#/gradear'), empty('Ya no está', 'Este gradeo se ha borrado.')); return; }
  const meter = (name, value, max, label, text) => h('div', { class: 'meter' }, h('span', {}, name), h('div', {}, h('i', { style: `width:${(value / max) * 100}%` })), h('span', {}, label), text && h('p', { class: 'small dim' }, text));
  const maxP = Math.max(...g.probabilidades.map((p) => p.porcentaje));
  const range = g.rango[0] === g.rango[1] ? `PSA ${g.nota}` : `entre PSA ${g.rango[0]} y ${g.rango[1]}`;
  root.replaceChildren(topBar('', '#/gradear'),
    h('div', { class: 'slab' }, h('div', { class: 'plate' }, h('div', {}, h('b', {}, String(g.nota))), h('div', {}, h('small', {}, g.carta.nombre), h('small', {}, [g.carta.numero, g.carta.total].filter(Boolean).join('/')), h('small', {}, 'Estimación, no oficial'))), h('div', { class: 'well' }, h('img', { src: g.local || photoUrl(g.photo) || '', alt: 'Tu foto de la carta' }))),
    h('div', { style: 'margin-top:18px' }, h('h3', {}, `Lo más probable: ${range}`), h('p', { style: 'margin-top:6px' }, g.resumen)),
    h('h2', {}, `Puede llegar a PSA ${g.potencial.nota}`), h('p', { class: 'panel' }, g.potencial.explicacion),
    h('h2', {}, 'Probabilidad de cada nota'), h('div', { class: 'panel' }, g.probabilidades.map((p) => meter(`PSA ${p.nota}`, p.porcentaje, maxP, `${p.porcentaje}%`))),
    h('h2', {}, 'Apartado por apartado'), h('div', { class: 'panel' },
      [['Centrado', g.centrado, [g.centrado_frontal && `Frontal ${g.centrado_frontal}`, g.centrado_trasero && `reverso ${g.centrado_trasero}`].filter(Boolean).join(', ')], ['Esquinas', g.esquinas], ['Bordes', g.bordes], ['Superficie', g.superficie]].map(([n, s, extra]) => meter(n, s.nota, 10, String(s.nota).replace('.', ','), [extra, s.motivo].filter(Boolean).join('. ')))),
    h('h2', {}, 'Defectos vistos'), g.defectos.length ? h('div', { class: 'list' }, g.defectos.map((d) => h('div', {}, h('span', { class: 'grow' }, h('span', { class: 'title' }, `${d.zona}, ${d.lado}`), h('span', { class: 'small dim sub' }, d.descripcion)), h('span', { class: `pill ${{ grave: 'bad', media: 'warn' }[d.gravedad] || ''}` }, d.gravedad[0].toUpperCase() + d.gravedad.slice(1))))) : h('p', { class: 'panel' }, 'No se ve ningún defecto en las fotos.'),
    values(g, id),
    h('p', { class: 'small dim', style: 'margin-top:20px' }, `Hecho ${ago(g.at)}${g.conReverso ? '' : ', sin foto del reverso'}. Una foto no muestra arañazos finos ni marcas de presión: revisa la carta con lupa y luz lateral antes de pagar el gradeo.`),
    h('button', { class: 'link', onclick: async () => { if (!await ask('Borrar gradeo', 'Se borrarán la valoración y la foto.', 'Borrar')) return; try { await saved.del('gradeos', id); recent.delete(id); await deletePhoto(g.photo); nav.back('#/gradear'); } catch (e) { toast(e.message); } } }, 'Borrar gradeo'));
}

/** Lo que se paga por la misma carta según la nota, para decidir si compensa gradear. */
function values(g, id) {
  if (!g.card) return h('p', { class: 'note', style: 'margin-top:24px' }, 'No he encontrado esta carta en el catálogo, así que no puedo enseñarte su precio. Búscala a mano en Cartas.');
  const box = h('div', {}, spinner());
  const key = (gr) => `card:${g.card.lang}:${g.card.id}:${gr}`;
  getItem(key('RAW')).then((v) => {
    const paint = (prices) => {
      const at = new Map((prices || []).map((p) => [p.grade, p]));
      const grades = [...new Set(['RAW', ...at.keys(), `PSA${g.nota}`, `PSA${g.potencial.nota}`])].sort((a, b) => (a === 'RAW' ? -1 : b === 'RAW' ? 1 : a.slice(3) - b.slice(3)));
      const btn = h('button', { class: 'btn wide', onclick: async () => {
        wait.replaceChildren(waiting('Buscando ventas por nota…')); btn.disabled = true;
        try { const found = await gradePrices(v); if (!found.length) toast('No he encontrado precios por nota'); g.precios = found; paint(found); const doc = { ...g }; delete doc.id; delete doc.local; await saved.set('gradeos', id, doc).catch(() => {}); } catch (e) { wait.replaceChildren(errorBox(e)); btn.disabled = false; }
      } }, prices?.length ? 'Volver a buscar precios' : 'Buscar precios por nota');
      const wait = h('div');
      box.replaceChildren(h('div', { class: 'list' }, grades.map((gr) => {
        const p = gr === 'RAW' && v.cm?.trend ? { price: v.cm.trend, currency: 'EUR' } : at.get(gr);
        return h('div', {}, h('span', { class: 'grow' }, h('a', { class: 'title', href: itemHref(key(gr)) }, gr === 'RAW' ? 'Sin gradear' : gradeName(gr)), p?.url && h('span', { class: 'small sub' }, external(p.url, {}, 'Ver la fuente'))), h('span', { class: 'price' }, p ? money(p.price, p.currency) : '—'));
      })), h('div', { class: 'stack', style: 'margin-top:12px' }, wait, btn));
    };
    paint(g.precios);
  }).catch((e) => box.replaceChildren(errorBox(e)));
  return h('div', {}, h('h2', {}, 'A cuánto se vende según la nota'), box);
}
