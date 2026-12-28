// fetch a APIs conocidas, con límite de tiempo y errores legibles.
export async function getJson(url, { headers = {}, timeout = 20_000, method = 'GET', body } = {}) {
  let res;
  try {
    res = await fetch(url, { method, body, headers: { accept: 'application/json', ...headers }, signal: AbortSignal.timeout(timeout) });
  } catch (e) {
    throw new SourceError(`No se pudo conectar con ${new URL(url).hostname}`, 0, e);
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new SourceError(`${new URL(url).hostname} respondió ${res.status}`, res.status, text.slice(0, 300));
  }
  return res.json();
}

export class SourceError extends Error {
  constructor(message, status, detail) { super(message); this.status = status; this.detail = detail; }
}

/** Caché en memoria con caducidad; las peticiones simultáneas a la misma clave comparten una sola llamada. */
export class Cache {
  constructor(max = 500) { this.max = max; this.map = new Map(); }
  async get(key, ttl, load) {
    const hit = this.map.get(key);
    if (hit && (hit.pending || Date.now() - hit.at < ttl)) return hit.pending || hit.value;
    const pending = load().then((value) => {
      this.map.delete(key);
      this.map.set(key, { value, at: Date.now() });
      while (this.map.size > this.max) this.map.delete(this.map.keys().next().value);
      return value;
    }, (e) => { this.map.delete(key); throw e; });
    this.map.set(key, { pending, at: Date.now() });
    return pending;
  }
}
