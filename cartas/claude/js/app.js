import { albumView, setView } from './album.js';
import { alertsView } from './avisos.js';
import { gradeView, gradingView } from './grade.js';
import { itemView } from './item.js';
import { cardsView, sealedView } from './search.js';
import { $, errorBox, h, icon, nav, topBar } from './ui.js';

const TABS = [['gradear', 'Gradear', 'scan'], ['cartas', 'Cartas', 'chart'], ['sellado', 'Sellado', 'box'], ['album', 'Álbum', 'album']];
const root = $('view');
let turn = 0;

async function route() {
  const mine = ++turn;
  const [path, query] = nav.here.slice(2).split('?');
  const [page, ...args] = path.split('/').map(decodeURIComponent);
  document.querySelectorAll('dialog').forEach((d) => d.close());
  const tab = page === 'gradeo' ? 'gradear' : page === 'item' ? (args[0]?.startsWith('sealed') ? 'sellado' : 'cartas') : page;
  for (const a of $('tabs').children) if (a.dataset.tab === tab) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  const box = h('div'); // cada pantalla pinta en su propio contenedor: una respuesta tardía no pisa a la siguiente
  root.replaceChildren(box); scrollTo(0, 0);
  const view = {
    gradear: () => gradeView(box), gradeo: () => gradingView(box, args[0]), sellado: () => sealedView(box), item: () => itemView(box, args[0] || ''),
    album: () => (args.length === 2 ? setView(box, ...args) : albumView(box)), avisos: () => alertsView(box),
  }[page] || (() => cardsView(box, new URLSearchParams(query)));
  try { await view(); } catch (e) { if (mine === turn) box.replaceChildren(topBar('CartaLab'), errorBox(e, route)); }
}

$('tabs').replaceChildren(...TABS.map(([id, name, ic]) => h('a', { href: `#/${id}`, 'data-tab': id }, icon(ic), name)));
nav.onroute = route;
// Al publicarse precios nuevos la página se recarga sola: se vuelve a la pantalla en la que estabas.
const hot = globalThis.claude?.hot;
hot?.snapshot?.(() => ({ stack: nav.stack.slice(-20) }));
const start = (d) => { if (Array.isArray(d?.stack) && d.stack.length) nav.stack = d.stack.map(String); route(); };
if (hot?.ready) hot.ready(start); else start(hot?.data);
