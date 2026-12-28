// Avisos al iPhone (Web Push). Las claves VAPID se crean solas y se guardan en la base de datos.
import { generateVAPIDKeys, sendNotification } from 'web-push';
import { config } from './config.js';

let vapid = null;
export async function initPush(db) {
  vapid = await db.getKv('vapid');
  if (!vapid) { vapid = generateVAPIDKeys(); await db.setKv('vapid', vapid); }
}
export const publicKey = () => vapid.publicKey;

export async function notify(db, { title, body, url = '/' }, send = sendNotification) {
  await db.query('INSERT INTO alerts(title, body, url) VALUES($1,$2,$3)', [title, body, url]);
  const subs = await db.query('SELECT endpoint, sub FROM push_subs');
  const results = await Promise.all(subs.map(async ({ endpoint, sub }) => {
    try {
      await send(sub, JSON.stringify({ title, body, url }), {
        TTL: 3600, urgency: 'high', timeout: 15_000,
        vapidDetails: { subject: config.pushContact, publicKey: vapid.publicKey, privateKey: vapid.privateKey },
      });
      return true;
    } catch (e) {
      if (e.statusCode === 404 || e.statusCode === 410) await db.query('DELETE FROM push_subs WHERE endpoint=$1', [endpoint]);
      else console.error('Push:', e.statusCode || '', e.message);
      return false;
    }
  }));
  return results.filter(Boolean).length;
}
