import { $, api, app, errorBox, h, icon, topBar } from './ui.js';
import { alertsView } from './alerts.js';
import { albumView, setView } from './album.js';
import { gradeView, gradingView } from './grade.js';
import { itemView } from './item.js';
import { cardsView, sealedView } from './search.js';

const TABS = [['gradear', 'Gradear', 'scan'], ['cartas', 'Cartas', 'chart'], ['sellado', 'Sellado', 'box'], ['album', 'Álbum', 'album']];
const root = $('view');
let refresh = null, lastRefresh = 0, turn = 0;

async function route() {
  const mine = ++turn;
  const [path, query] = (location.hash.slice(2) || 'cartas').split('?');
  const [page, ...args] = path.split('/').map(decodeURIComponent);
  const params = new URLSearchParams(query);
  refresh = null;
  document.querySelectorAll('dialog').forEach((d) => d.close());
  const tab = page === 'gradeo' ? 'gradear' : page === 'item' ? (args[0]?.startsWith('sealed') ? 'sellado' : 'cartas') : page;
  for (const a of $('tabs').children) if (a.dataset.tab === tab) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  const view = {
    gradear: () => gradeView(page0), gradeo: () => gradingView(page0, args[0]), cartas: () => cardsView(page0, params), sellado: () => sealedView(page0),
    item: () => itemView(page0, args[0] || ''), album: () => (args.length === 2 ? setView(page0, ...args) : albumView(page0)), avisos: () => alertsView(page0),
  }[page];
  if (!view) { location.replace('#/cartas'); return; }
  const page0 = h('div'); // cada pantalla pinta en su propio contenedor: una respuesta tardía no pisa a la siguiente
  root.replaceChildren(page0); scrollTo(0, 0);
  try {
    const again = await view();
    if (mine === turn) { refresh = typeof again === 'function' ? again : null; lastRefresh = Date.now(); }
  } catch (e) { if (mine === turn) page0.replaceChildren(topBar('CartaLab'), errorBox(e, route)); }
}

function login() {
  $('tabs').hidden = true; turn++;
  const msg = h('p', { class: 'note err', hidden: true });
  const code = h('input', { class: 'field', type: 'password', name: 'code', autocomplete: 'current-password', required: true });
  root.replaceChildren(h('form', { class: 'login', onsubmit: async (e) => {
    e.preventDefault(); msg.hidden = true;
    try { await api('/login', { method: 'POST', body: { code: code.value } }); await boot(); } catch (err) { msg.textContent = err.message; msg.hidden = false; }
  } }, h('h1', {}, 'CartaLab'), h('p', { class: 'dim' }, 'Gradea, consulta precios y completa tu álbum.'), h('label', { class: 'lab' }, 'Tu código', code), msg, h('button', { class: 'btn main wide' }, 'Entrar')));
}
app.onLogout = login;

async function boot() {
  try { app.meta = await api('/meta'); } catch (e) { if (e.status !== 401) root.replaceChildren(topBar('CartaLab'), errorBox(e, boot)); return; }
  $('tabs').replaceChildren(...TABS.map(([id, name, ic]) => h('a', { href: `#/${id}`, 'data-tab': id }, icon(ic), name)));
  $('tabs').hidden = false;
  await route();
}

const due = () => { if (refresh && !document.hidden && Date.now() - lastRefresh >= app.meta.refreshMs) { lastRefresh = Date.now(); refresh(); } };
setInterval(due, 15_000);
document.addEventListener('visibilitychange', due);
addEventListener('hashchange', () => app.meta && route());
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
  navigator.serviceWorker.addEventListener('message', (e) => { if (e.data?.go) location.hash = e.data.go; });
}
boot();
