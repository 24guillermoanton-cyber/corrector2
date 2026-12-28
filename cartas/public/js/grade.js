import { ago, api, app, empty, errorBox, face, h, icon, itemHref, money, shrink, spinner, toast, topBar } from './ui.js';

const shots = {}; // archivos elegidos: sobreviven a cambiar de pestaña
const SLOTS = [['front', 'Frontal'], ['back', 'Reverso'], ['extra1', 'Detalle de una esquina'], ['extra2', 'Otro detalle']];

export async function gradeView(root) {
  const out = h('div');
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
  const form = h('div', { class: 'stack' }, h('p', { class: 'dim' }, 'Fotografía la carta sin funda, desde arriba, sobre fondo oscuro y con luz sin reflejos.'), grid, btn,
    !app.meta.services.claude && h('p', { class: 'note' }, 'Para gradear falta añadir la clave de Claude en el servidor.'));
  const past = h('div');
  root.replaceChildren(topBar('Gradear'), form, out, past);

  async function run() {
    btn.disabled = true; btn.textContent = 'Mirando esquinas, bordes y centrado…'; out.replaceChildren();
    for (const s of grid.children) if (s.classList.contains('on')) s.classList.add('scan');
    try {
      const body = {};
      for (const [k] of SLOTS) if (shots[k]) body[k] = await shrink(shots[k].file, 2400);
      body.thumb = await shrink(shots.front.file, 700, 0.8);
      const r = await api('/grade', { method: 'POST', body });
      for (const k of Object.keys(shots)) { URL.revokeObjectURL(shots[k].url); delete shots[k]; }
      location.hash = `#/gradeo/${r.id}`;
    } catch (e) {
      out.replaceChildren(h('div', { style: 'height:12px' }), errorBox(e));
      for (const s of grid.children) s.classList.remove('scan');
      btn.disabled = false; btn.textContent = 'Gradear carta';
    }
  }

  const list = await api('/gradings');
  past.replaceChildren(h('h2', {}, 'Tus gradeos'), list.length ? h('div', { class: 'cards' }, list.map((g) => h('a', { href: `#/gradeo/${g.id}` }, face(`/api/gradings/${g.id}/thumb`, g.carta.nombre), h('b', {}, `PSA ${g.nota} estimado`), h('div', { class: 'dim' }, g.carta.nombre)))) : empty('Aún no has gradeado ninguna', 'La estimación tarda alrededor de un minuto.'));
}

export async function gradingView(root, id) {
  root.replaceChildren(topBar('', '#/gradear'), spinner());
  const g = (await api('/gradings')).find((x) => String(x.id) === id);
  if (!g) { root.replaceChildren(topBar('', '#/gradear'), empty('Ya no está', 'Este gradeo se ha borrado.')); return; }
  const meter = (name, value, max, label, text) => h('div', { class: 'meter' }, h('span', {}, name), h('div', {}, h('i', { style: `width:${(value / max) * 100}%` })), h('span', {}, label), text && h('p', { class: 'small dim' }, text));
  const maxP = Math.max(...g.probabilidades.map((p) => p.porcentaje));
  const range = g.rango[0] === g.rango[1] ? `PSA ${g.nota}` : `entre PSA ${g.rango[0]} y ${g.rango[1]}`;
  root.replaceChildren(topBar('', '#/gradear'),
    h('div', { class: 'slab' }, h('div', { class: 'plate' }, h('div', {}, h('b', {}, String(g.nota))), h('div', {}, h('small', {}, g.carta.nombre), h('small', {}, [g.carta.numero, g.carta.total].filter(Boolean).join('/')), h('small', {}, 'Estimación, no oficial'))), h('div', { class: 'well' }, h('img', { src: `/api/gradings/${g.id}/thumb`, alt: 'Tu foto de la carta' }))),
    h('div', { style: 'margin-top:18px' }, h('h3', {}, `Lo más probable: ${range}`), h('p', { style: 'margin-top:6px' }, g.resumen)),
    h('h2', {}, `Puede llegar a PSA ${g.potencial.nota}`), h('p', { class: 'panel' }, g.potencial.explicacion),
    h('h2', {}, 'Probabilidad de cada nota'), h('div', { class: 'panel' }, g.probabilidades.map((p) => meter(`PSA ${p.nota}`, p.porcentaje, maxP, `${p.porcentaje}%`))),
    h('h2', {}, 'Apartado por apartado'), h('div', { class: 'panel' },
      [['Centrado', g.centrado, [g.centrado_frontal && `Frontal ${g.centrado_frontal}`, g.centrado_trasero && `reverso ${g.centrado_trasero}`].filter(Boolean).join(', ')], ['Esquinas', g.esquinas], ['Bordes', g.bordes], ['Superficie', g.superficie]].map(([n, s, extra]) => meter(n, s.nota, 10, String(s.nota).replace('.', ','), [extra, s.motivo].filter(Boolean).join('. ')))),
    h('h2', {}, 'Defectos vistos'), g.defectos.length ? h('div', { class: 'list' }, g.defectos.map((d) => h('div', {}, h('span', { class: 'grow' }, h('span', { class: 'title' }, `${d.zona}, ${d.lado}`), h('span', { class: 'small dim', style: 'display:block' }, d.descripcion)), h('span', { class: `pill ${{ grave: 'bad', media: 'warn' }[d.gravedad] || ''}` }, d.gravedad[0].toUpperCase() + d.gravedad.slice(1))))) : h('p', { class: 'panel' }, 'No se ve ningún defecto en las fotos.'),
    values(g),
    h('p', { class: 'small dim', style: 'margin-top:20px' }, `Hecho ${ago(g.at)}${g.conReverso ? '' : ', sin foto del reverso'}. Una foto no muestra arañazos finos ni marcas de presión: revisa la carta con lupa y luz lateral antes de pagar el gradeo.`),
    h('button', { class: 'link', onclick: async () => { if (!confirm('¿Borrar este gradeo?')) return; try { await api(`/gradings/${g.id}`, { method: 'DELETE' }); location.hash = '#/gradear'; } catch (e) { toast(e.message); } } }, 'Borrar gradeo'));
}

/** Precio real de la misma carta en cada nota, para decidir si compensa gradear. */
function values(g) {
  if (!g.card) return h('p', { class: 'note', style: 'margin-top:24px' }, 'No he encontrado esta carta en el catálogo, así que no puedo enseñarte su precio.');
  const grades = [...new Set(['RAW', `PSA${g.nota}`, `PSA${g.potencial.nota}`, 'PSA9', 'PSA10'])].sort((a, b) => (a === 'RAW' ? -1 : b === 'RAW' ? 1 : a.slice(3) - b.slice(3)));
  const list = h('div', { class: 'list' }, grades.map((gr) => {
    const price = h('span', { class: 'price' }, '…'), sub = h('span', { class: 'small dim', style: 'display:block' });
    const key = `card:${g.card.lang}:${g.card.id}:${gr}`;
    api(`/items/${encodeURIComponent(key)}`).then((v) => { price.textContent = v.best ? money(v.best.total) : '—'; sub.textContent = v.best ? `El más barato, en ${v.best.source}${v.best.doubts?.length ? ' (sin confirmar)' : ''}` : app.meta.services.ebay ? 'Sin anuncios ahora' : 'Falta la clave de eBay'; }).catch(() => { price.textContent = '—'; });
    return h('a', { href: itemHref(key) }, h('span', { class: 'grow' }, h('span', { class: 'title' }, gr === 'RAW' ? 'Sin gradear' : gr.replace('PSA', 'PSA ')), sub), price);
  }));
  return h('div', {}, h('h2', {}, 'A cuánto se vende según la nota'), list);
}
