// Descarga de páginas que escribe el usuario. Nunca toca la red interna: cada IP se comprueba
// en el momento de conectar (también tras una redirección), así que tampoco sirve cambiar el DNS a mitad.
import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import zlib from 'node:zlib';
import { UserError } from './items.js';

const blocked = new net.BlockList();
for (const [ip, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]]) blocked.addSubnet(ip, bits, 'ipv4');

export function isPublicIp(ip) {
  if (net.isIPv4(ip)) return !blocked.check(ip, 'ipv4');
  if (!net.isIPv6(ip)) return false;
  const mapped = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
  if (mapped) return isPublicIp(mapped[1]);
  return /^[23][0-9a-f]{3}:/i.test(ip) && !/^(2001:0?db8|2001:0{0,4}:|2002:)/i.test(ip); // solo unicast global
}

export function checkUrl(raw) {
  let u;
  try { u = new URL(raw); } catch { throw new UserError('El enlace no es válido'); }
  if (!/^https?:$/.test(u.protocol) || u.port || u.username || u.password) throw new UserError('El enlace no es válido');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host) ? !isPublicIp(host) : !host.includes('.') || /\.(local|internal|localhost)$/i.test(host)) throw new UserError('Ese enlace no es de una tienda pública');
  return u;
}

function safeLookup(host, opts, cb) {
  dns.lookup(host, { ...opts, all: true }, (err, list) => {
    if (err) return cb(err);
    const ok = list.filter((a) => isPublicIp(a.address));
    if (!ok.length) return cb(new Error('Dirección no permitida'));
    return opts.all ? cb(null, ok) : cb(null, ok[0].address, ok[0].family);
  });
}

const MAX = 6 * 1024 * 1024;
function once(u) {
  return new Promise((resolve, reject) => {
    const req = (u.protocol === 'https:' ? https : http).request(u, {
      lookup: safeLookup, signal: AbortSignal.timeout(20_000),
      headers: {
        'user-agent': 'Mozilla/5.0 (compatible; CartaLab/1.0; avisos de stock)', accept: 'text/html,application/json;q=0.9,*/*;q=0.5',
        'accept-language': 'es-ES,es;q=0.9,en;q=0.7', 'accept-encoding': 'gzip, deflate, br',
      },
    }, (res) => {
      const enc = res.headers['content-encoding'];
      const z = enc === 'gzip' || enc === 'deflate' ? zlib.createUnzip() : enc === 'br' ? zlib.createBrotliDecompress() : null;
      const body = z ? res.pipe(z) : res;
      const chunks = []; let size = 0;
      res.on('error', reject);
      body.on('error', reject);
      body.on('data', (c) => { size += c.length; if (size > MAX) { req.destroy(); reject(new Error('Página demasiado grande')); } else chunks.push(c); });
      body.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
    req.end();
  });
}

export async function fetchPage(raw) {
  let u = checkUrl(raw);
  for (let i = 0; i < 5; i++) {
    const r = await once(u);
    if (r.status >= 300 && r.status < 400 && r.headers.location) { u = checkUrl(new URL(r.headers.location, u).href); continue; }
    return { ...r, url: u.href };
  }
  throw new Error('Demasiadas redirecciones');
}
