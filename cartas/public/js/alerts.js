import { ago, api, app, empty, external, h, toast, topBar } from './ui.js';

const installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
/** 'on' | 'ask' | 'denied' | 'install' (iPhone sin instalar) | 'no' */
export function pushState() {
  if (isIos() && !installed()) return 'install';
  if (!('PushManager' in window) || !('Notification' in window)) return 'no';
  return { granted: 'on', denied: 'denied' }[Notification.permission] || 'ask';
}
const keyBytes = (k) => Uint8Array.from(atob(k.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

export async function enablePush() {
  if (await Notification.requestPermission() !== 'granted') throw new Error('No has dado permiso para los avisos');
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription() || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(app.meta.vapidKey) });
  const { sent } = await api('/push', { method: 'POST', body: { sub } });
  if (!sent) throw new Error('El iPhone aceptó, pero el aviso de prueba no salió. Inténtalo otra vez.');
}

export async function alertsView(root) {
  const state = pushState();
  const status = {
    on: h('div', { class: 'row panel' }, h('p', { class: 'grow' }, 'Los avisos están activados en este móvil.'), h('button', { class: 'btn thin', onclick: () => enablePush().then(() => toast('Aviso de prueba enviado')).catch((e) => toast(e.message)) }, 'Probar')),
    ask: h('div', { class: 'panel stack' }, h('p', {}, 'Activa los avisos para enterarte de restocks y bajadas aunque tengas la app cerrada.'), h('button', { class: 'btn main wide', onclick: () => enablePush().then(() => alertsView(root)).catch((e) => toast(e.message)) }, 'Activar avisos')),
    denied: h('p', { class: 'note' }, 'Los avisos están bloqueados. Actívalos en Ajustes, Notificaciones, CartaLab.'),
    install: h('p', { class: 'note' }, 'Para recibir avisos, añade la app a tu pantalla de inicio: en Safari pulsa Compartir y «Añadir a pantalla de inicio». Luego ábrela desde ahí.'),
    no: h('p', { class: 'note' }, 'Este navegador no admite avisos.'),
  }[state];
  const list = h('div');
  root.replaceChildren(topBar('', '#/cartas'), h('h1', {}, 'Avisos'), h('div', { style: 'margin-top:16px' }, status), h('h2', {}, 'Últimos avisos'), list);
  const rows = await api('/alerts');
  list.replaceChildren(rows.length ? h('div', { class: 'list' }, rows.map((a) => {
    const kids = [h('span', { class: 'grow' }, h('span', { class: 'title' }, a.title), h('span', { class: 'small dim', style: 'display:block' }, a.body)), h('span', { class: 'small dim' }, ago(a.at))];
    return a.url?.startsWith('http') ? external(a.url, {}, kids) : h('a', { href: (a.url || '/#/avisos').replace(/^\//, '') }, kids);
  })) : empty('Nada por ahora', 'Sigue una carta, un producto o la página de una tienda y aparecerá aquí.'));
}
