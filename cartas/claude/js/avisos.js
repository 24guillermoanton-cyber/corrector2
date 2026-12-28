import { newId, saved } from './datos.js';
import { checkStock } from './ia.js';
import { ago, empty, errorBox, external, gradeName, h, icon, itemHref, money, spinner, toast, topBar } from './ui.js';

const pill = (s) => h('span', { class: `pill ${{ si: 'good', no: 'bad' }[s] || ''}` }, { si: 'Hay stock', no: 'Agotado' }[s] || 'Sin confirmar');
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };

export async function alertsView(root) {
  const list = h('div', {}, spinner()), news = h('div');
  const input = h('input', { class: 'field', type: 'url', id: 'url', inputmode: 'url', placeholder: 'https://tienda.com/producto', required: true, 'aria-label': 'Enlace del producto' });
  const name = h('input', { class: 'field', id: 'producto', placeholder: 'Nombre del producto', required: true, maxLength: 120, 'aria-label': 'Nombre del producto' });
  const form = h('form', { class: 'stack', onsubmit: async (e) => {
    e.preventDefault();
    if (!/^https?:\/\/[^/]+\.[^/]+/.test(input.value)) { toast('Ese enlace no es válido'); return; }
    try { await saved.set('avisos', `web-${newId()}`, { key: null, kind: 'web', name: name.value.trim(), detail: hostOf(input.value), url: input.value.trim(), stock: '?', price: null, currency: 'EUR', target: null, checkedAt: null, at: new Date().toISOString() }); form.reset(); toast('Guardado'); load(); } catch (err) { toast(err.message); }
  } }, name, input, h('button', { class: 'btn wide' }, 'Vigilar esta página'));
  root.replaceChildren(topBar('', '#/cartas'), h('h1', {}, 'Avisos'),
    h('p', { class: 'dim', style: 'margin:8px 0 0' }, 'Una vez al día se comprueba lo que sigues. Si hay restock o baja de tu precio, llega un aviso por la app de Claude y queda apuntado aquí.'),
    news, h('h2', {}, 'Lo que sigues'), list, h('h2', {}, 'Vigilar una tienda'), form,
    h('p', { class: 'small dim', style: 'margin-top:12px' }, 'La IA busca la página en internet; no puede entrar en ella. Si la tienda no enseña su stock en los buscadores, saldrá «Sin confirmar».'));

  const row = (w) => {
    const btn = h('button', { class: 'btn thin', onclick: async () => {
      btn.disabled = true; btn.textContent = 'Mirando…';
      try {
        const r = await checkStock({ url: w.url, name: w.en || w.name });
        const { id, ...doc } = w;
        await saved.set('avisos', id, { ...doc, stock: r.stock, price: r.price ?? w.price, currency: r.price ? r.currency : w.currency, detailStock: r.detail, checkedAt: new Date().toISOString() });
        toast(r.detail || 'Comprobado'); load();
      } catch (e) { toast(e.message); btn.disabled = false; btn.textContent = 'Comprobar'; }
    } }, 'Comprobar');
    const title = w.key ? h('a', { class: 'title', href: itemHref(w.key) }, w.name) : external(w.url, { class: 'title' }, w.name);
    return h('div', {}, h('span', { class: 'grow' }, title, h('span', { class: 'small dim sub' }, [w.grade && gradeName(w.grade), w.detail, w.target && `aviso a ${money(w.target)}`, w.price && money(w.price, w.currency)].filter(Boolean).join(' · ')),
      w.kind !== 'card' && h('span', { style: 'display:block;margin-top:4px' }, pill(w.stock), w.checkedAt && h('span', { class: 'small dim' }, ` ${ago(w.checkedAt)}`))),
    w.kind !== 'card' && btn,
    h('button', { class: 'icon-btn', 'aria-label': `Dejar de seguir ${w.name}`, onclick: async () => { try { await saved.del('avisos', w.id); load(); } catch (e) { toast(e.message); } } }, icon('x')));
  };
  const load = async () => {
    try {
      const [all, notes] = await Promise.all([saved.list('avisos'), saved.list('novedades')]);
      list.replaceChildren(all.length ? h('div', { class: 'list' }, all.sort((a, b) => String(b.at).localeCompare(String(a.at))).map(row)) : empty('Nada por ahora', 'Abre una carta o un producto y pulsa «Avísame de restock o bajada».'));
      const last = notes.sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 20);
      news.replaceChildren(...(last.length ? [h('h2', {}, 'Novedades'), h('div', { class: 'list' }, last.map((n) => { const kids = [h('span', { class: 'grow' }, h('span', { class: 'title' }, n.title), h('span', { class: 'small dim sub' }, n.body)), h('span', { class: 'small dim' }, ago(n.at))]; return /^https:\/\//.test(n.url || '') ? external(n.url, {}, kids) : h('div', {}, kids); }))] : []));
    } catch (e) { list.replaceChildren(errorBox(e, load)); }
  };
  await load();
}
