import { createApp } from './app.js';
import { config } from './config.js';
import { openDb } from './db.js';
import * as ebay from './ebay.js';
import { initPush } from './push.js';
import { start } from './scheduler.js';

if (config.production && config.appPassword.length < 6) {
  console.error('Falta APP_PASSWORD (mínimo 6 caracteres): sin código, cualquiera podría gastar tu saldo de IA.');
  process.exit(1);
}

const db = await openDb(config);
await initPush(db);
await ebay.loadUsage(db);
const server = createApp({ db }).listen(config.port, () => console.log(`CartaLab en http://localhost:${config.port}`));
const stop = start(db);

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.once(sig, () => {
    stop();
    server.close(async () => { await ebay.saveUsage(db).catch(() => {}); await db.close(); process.exit(0); });
    server.closeIdleConnections();
    setTimeout(() => process.exit(0), 8000).unref();
  });
}
