// Todo lo que se le pide a Claude. Usa el plan de quien abre la página: no hay claves ni servidor.
import { LANGS } from './items.js';

let ready;
const sampler = () => (ready ??= Promise.resolve(globalThis.claude?.use?.('sample') ?? null).catch(() => null));
const ERR = {
  not_granted: 'No has dado permiso para usar Claude en esta app. Vuelve a abrirla y acéptalo.', sampling_disabled: 'Claude no está disponible en tu cuenta.',
  rate_limited: 'Has llegado al límite de uso por ahora. Prueba más tarde.', session_expired: 'Tu sesión de Claude ha caducado. Vuelve a entrar.',
  image_rejected: 'Esa foto no se puede usar. Prueba con otra.', images_unavailable: 'Aquí no se pueden enviar fotos a la IA. Ábrela en la app de Claude o en claude.ai.',
  web_search_unavailable: 'Aquí no se puede buscar en internet.', refused: 'La IA no ha querido responder a esto.', cancelled: 'Cancelado.',
};
async function call(fn) {
  const sample = await sampler();
  if (!sample) throw new Error('La IA solo funciona con la app abierta desde Claude y tu sesión iniciada.');
  try { return await fn(sample); } catch (e) {
    if (e instanceof Error && !e.code) throw e;
    throw new Error(e.reason === 'usage_limit' ? 'Has gastado el uso de tu plan de Claude por ahora. Vuelve cuando se renueve.' : ERR[e.code] || 'La IA no ha podido responder. Inténtalo de nuevo.');
  }
}
/** Primer objeto JSON completo que haya en el texto (puede venir con frases alrededor). */
export function readJson(text) {
  const end = text.lastIndexOf('}');
  for (let i = text.indexOf('{'); i >= 0 && i < end; i = text.indexOf('{', i + 1)) {
    try { return JSON.parse(text.slice(i, end + 1)); } catch { /* sigue buscando */ }
  }
  throw new Error('La IA ha respondido algo que no se entiende. Inténtalo de nuevo.');
}
const askImages = (prompt, images, modelTier) => call(async (sample) => {
  if (!(await sample.limits().catch(() => null))?.images) throw Object.assign(new Error(), { code: 'images_unavailable' });
  return sample.json(prompt, { images, modelTier });
});
const askWeb = (prompt) => call(async (sample) => {
  if (!(await sample.limits().catch(() => null))?.webSearch) throw Object.assign(new Error(), { code: 'web_search_unavailable' });
  const { text, sources } = await sample(prompt, { webSearch: true, cache: false });
  return { data: readJson(text), sources: sources || [] };
});

// ---------- Fotos ----------
const str = (v, n = 400) => (typeof v === 'string' ? v : v == null ? '' : String(v)).slice(0, n);
const num = (v) => { const n = typeof v === 'string' ? Number(v.replace(',', '.')) : v; return Number.isFinite(n) ? n : null; };
const CARD = `{"es_carta_pokemon":true,"nombre":"nombre tal como está impreso","nombre_ingles":"nombre oficial en inglés","numero":"199 si pone 199/165; vacío si no se lee","total":"165 si pone 199/165; vacío si no hay","idioma":"uno de: ${Object.keys(LANGS).join(', ')}"}`;
const card = (c) => ({ es: c?.es_carta_pokemon !== false, nombre: str(c?.nombre, 80), nombre_ingles: str(c?.nombre_ingles, 80), numero: str(c?.numero, 12), total: str(c?.total, 12), idioma: LANGS[c?.idioma] ? c.idioma : 'en' });

export async function identify(photo) {
  const c = card(await askImages(`Identifica la carta del JCC Pokémon de la foto. Lee solo lo que se ve impreso: si el número no se lee con claridad, déjalo vacío en vez de deducirlo. Responde solo con JSON:\n${CARD}`, [photo]));
  if (!c.es) throw new Error('No veo una carta Pokémon en la foto.');
  return c;
}

const GRADER = `Valoras el estado de cartas Pokémon a partir de fotos y estimas qué nota daría PSA. Hablas en español de España, claro y directo, a alguien que está decidiendo si pagar por gradearla.

Referencia de centrado PSA (máximo admitido, frontal y reverso): 10 → 55/45 y 75/25; 9 → 60/40 y 90/10; 8 → 65/35 y 90/10; 7 → 70/30 y 90/10.

Cómo valorar:
- Mide el centrado comparando la anchura de los bordes opuestos. Descuenta la perspectiva si la foto está inclinada.
- Recorre las cuatro esquinas, los cuatro bordes y la superficie de cada lado antes de decidir. Un punto blanco en el reverso, una línea de impresión o un arañazo visible ya suelen impedir un 10.
- Distingue el daño real de reflejos, polvo, funda o ruido de la foto. Si no puedes distinguirlo, no lo pongas como defecto: ensancha el reparto de probabilidades y explícalo en "potencial".
- Los arañazos finos del holo, las ondulaciones y las marcas de presión casi nunca se ven en una foto. Por eso no des nunca más de un 60 % a la nota 10, y no más de un 40 % si falta el reverso.
- No sugieras recortar, pulir, repintar ni prensar la carta: PSA la rechazaría como alterada. Quitar polvo suelto con un paño de microfibra sí es aceptable.
- Si la imagen no es una carta Pokémon, está muy borrosa o la carta sale cortada, pon foto_valida en false.

Responde solo con un objeto JSON con esta forma:
{"foto_valida":true,"problema_foto":"qué impide valorarla y cómo repetir la foto; vacío si es válida","carta":${CARD},
"centrado_frontal":"izquierda/derecha y arriba/abajo, p. ej. 55/45 · 60/40","centrado_trasero":"igual; vacío si no hay reverso",
"centrado":{"nota":9,"motivo":"una frase con lo que se ve"},"esquinas":{"nota":8.5,"motivo":""},"bordes":{"nota":9,"motivo":""},"superficie":{"nota":9,"motivo":""},
"defectos":[{"lado":"frontal|reverso","zona":"esquina superior izquierda","gravedad":"leve|media|grave","descripcion":""}],
"probabilidades":[{"nota":9,"porcentaje":55}],
"potencial":{"nota":9,"explicacion":"mejor nota realista si lo dudoso resulta ser polvo o brillo, de qué depende y qué comprobar a mano, en una o dos frases"},
"resumen":"dos frases como mucho, dirigidas al dueño de la carta"}
Las notas van de 1 a 10 y admiten medios puntos; las de "probabilidades" son enteras y sus porcentajes suman 100.`;

/** photos: [{ blob, label }] en el orden en que se envían. */
export async function grade(photos, hasBack) {
  const g = await askImages(`${GRADER}\n\nImágenes, en orden: ${photos.map((p, i) => `${i + 1}) ${p.label}`).join('; ')}.${hasBack ? '' : ' No hay foto del reverso.'}`, photos.map((p) => p.blob), 'complex');
  if (g?.foto_valida === false) throw new Error(str(g.problema_foto) || 'Con estas fotos no se puede valorar la carta. Repítelas con más luz y sin funda.');
  return normalizeGrading(g, hasBack);
}
const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
/** Asegura notas de 1 a 10, porcentajes que suman 100 y los topes que impone trabajar solo con fotos. */
export function normalizeGrading(g, hasBack) {
  const sub = (s) => ({ nota: clamp(Math.round((num(s?.nota) ?? 1) * 2) / 2, 1, 10), motivo: str(s?.motivo) });
  const parts = { centrado: sub(g?.centrado), esquinas: sub(g?.esquinas), bordes: sub(g?.bordes), superficie: sub(g?.superficie) };
  if (![g?.centrado, g?.esquinas, g?.bordes, g?.superficie].every((s) => num(s?.nota) != null)) throw new Error('La IA ha dejado la valoración a medias. Inténtalo de nuevo.');
  const byGrade = new Map();
  for (const p of Array.isArray(g.probabilidades) ? g.probabilidades : []) {
    if (num(p?.nota) == null) continue;
    const n = clamp(Math.round(num(p.nota)), 1, 10);
    byGrade.set(n, (byGrade.get(n) || 0) + Math.max(0, num(p.porcentaje) || 0));
  }
  let sum = [...byGrade.values()].reduce((a, b) => a + b, 0);
  if (!sum) { byGrade.set(clamp(Math.floor(Math.min(...Object.values(parts).map((p) => p.nota))), 1, 10), 1); sum = 1; }
  for (const [n, v] of byGrade) byGrade.set(n, (v / sum) * 100);
  const cap = hasBack ? 60 : 40, ten = byGrade.get(10) || 0;
  if (ten > cap) { byGrade.set(10, cap); byGrade.set(9, (byGrade.get(9) || 0) + ten - cap); }
  const probabilidades = [...byGrade].map(([nota, v]) => ({ nota, porcentaje: Math.round(v) })).filter((p) => p.porcentaje > 0).sort((a, b) => b.nota - a.nota);
  const top = probabilidades.reduce((a, b) => (b.porcentaje > a.porcentaje ? b : a)), real = probabilidades.filter((p) => p.porcentaje >= 10);
  return {
    ...parts, carta: card(g.carta), centrado_frontal: str(g.centrado_frontal, 60), centrado_trasero: hasBack ? str(g.centrado_trasero, 60) : '', resumen: str(g.resumen, 600),
    defectos: (Array.isArray(g.defectos) ? g.defectos : []).slice(0, 12).map((d) => ({ lado: str(d?.lado, 20), zona: str(d?.zona, 60), gravedad: ['leve', 'media', 'grave'].includes(d?.gravedad) ? d.gravedad : 'leve', descripcion: str(d?.descripcion) })),
    probabilidades, nota: top.nota, rango: [Math.min(top.nota, ...real.map((p) => p.nota)), Math.max(top.nota, ...real.map((p) => p.nota))],
    potencial: { nota: clamp(Math.round(num(g.potencial?.nota) ?? top.nota), top.nota, 10), explicacion: str(g.potencial?.explicacion) }, conReverso: hasBack,
  };
}

// ---------- Internet ----------
const norm = (u) => { try { const x = new URL(u); return x.protocol === 'https:' || x.protocol === 'http:' ? `${x.hostname.replace(/^www\./, '')}${x.pathname.replace(/\/$/, '')}`.toLowerCase() : null; } catch { return null; } };
const host = (u) => norm(u)?.split('/')[0] || null;
/** 'si' si la dirección salió tal cual en la búsqueda, 'web' si solo salió esa web, null si la IA se la ha inventado. */
export function trust(url, sources) {
  const n = norm(url); if (!n) return null;
  if (sources.some((s) => norm(s.url) === n)) return 'si';
  return sources.some((s) => host(s.url) === host(url)) ? 'web' : null;
}
const what = (v) => (v.kind === 'card'
  ? `la carta Pokémon "${v.en}"${v.name !== v.en ? ` (impresa como "${v.name}")` : ''}, número ${v.number}${v.official ? `/${v.official}` : ''}, colección "${v.setName}", en ${LANGS[v.lang].toLowerCase()}, ${v.grade === 'RAW' ? 'sin gradear (raw) y en buen estado' : `gradeada ${v.grade.replace('PSA', 'PSA ')}`}`
  : `el producto Pokémon sellado "${v.name}", en ${LANGS[v.lang].toLowerCase()}, nuevo y precintado`);
const OFFER = '{"tienda":"nombre de la web","url":"dirección exacta de la página del resultado","precio":0,"moneda":"EUR","envio":null,"stock":"si|no|?","dudas":["idioma","estado","colección","vigencia"]}';
const GUIDES = /(^|\.)(pricecharting|sportscardspro|psacard|pokemonpricetracker|tcgdex|limitlesstcg)\./; // publican precios, no venden
const cleanOffer = (o, sources) => {
  const precio = num(o?.precio), moneda = str(o?.moneda, 3).toUpperCase(), t = trust(o?.url, sources);
  if (!t || GUIDES.test(host(o.url)) || !(precio > 0) || !/^[A-Z]{3}$/.test(moneda)) return null;
  const envio = num(o.envio) >= 0 && o.envio != null ? num(o.envio) : null;
  const doubts = (Array.isArray(o.dudas) ? o.dudas : []).map((d) => str(d, 30)).filter(Boolean).slice(0, 3);
  if (t === 'web') doubts.push('el enlace');
  return { source: str(o.tienda, 40) || host(o.url), url: o.url, price: precio, shipping: envio, total: Math.round((precio + (envio || 0)) * 100) / 100, currency: moneda, stock: ['si', 'no'].includes(o.stock) ? o.stock : '?', doubts };
};
/** Ofertas ordenadas: primero en euros, con stock y sin dudas. */
export const sortOffers = (list) => [...list].sort((a, b) => (a.stock === 'no') - (b.stock === 'no') || (a.currency !== 'EUR') - (b.currency !== 'EUR') || (a.doubts.length > 0) - (b.doubts.length > 0) || a.total - b.total);

export async function findOffers(v) {
  const { data, sources } = await askWeb(`Busca en internet dónde se puede comprar ahora mismo más barato ${what(v)}, con envío a España.
Haz varias búsquedas, en inglés y en español. ${v.kind === 'card' ? 'Mira Cardmarket, eBay, TCGplayer, PriceCharting y tiendas de cartas.' : 'Mira tiendas españolas y europeas de cartas y juguetes, grandes superficies, Cardmarket y eBay.'}
Solo valen precios que aparezcan de verdad en los resultados. No calcules, no recuerdes y no inventes nada: si no hay precio, no pongas la oferta. Copia la url exacta del resultado. Descarta lotes, falsificaciones, otras notas, otros productos, anuncios terminados y guías de precios, que no venden nada. Pon en "dudas" lo que el resultado no deje claro; "vigencia" si no consta que siga hoy a la venta a ese precio.
"venta" es lo que se ha pagado hace poco por este mismo artículo (por ejemplo en PriceCharting), o null.
Responde solo con JSON: {"ofertas":[${OFFER}],"venta":{"precio":0,"moneda":"USD","url":"","detalle":"de dónde sale y de qué fecha; di si no consta la fecha"}}`);
  const offers = sortOffers((Array.isArray(data.ofertas) ? data.ofertas : []).map((o) => cleanOffer(o, sources)).filter(Boolean)).slice(0, 12);
  const s = data.venta, sale = s && num(s.precio) > 0 && trust(s.url, sources) && /^[A-Za-z]{3}$/.test(s.moneda || '') ? { price: num(s.precio), currency: s.moneda.toUpperCase(), url: s.url, detail: str(s.detalle, 160) } : null;
  return { offers, sale };
}

export async function gradePrices(v) {
  const { data, sources } = await askWeb(`Busca en internet cuánto se paga hoy por ${what({ ...v, grade: 'RAW' })} según su nota: sin gradear, PSA 7, PSA 8, PSA 9 y PSA 10. PriceCharting y las ventas de eBay suelen tenerlo. Coge siempre el precio más reciente y descarta los que tengan más de tres meses.
Solo valen precios que aparezcan de verdad en los resultados; si no encuentras una nota, no la pongas. Copia la url exacta.
Responde solo con JSON: {"precios":[{"nota":"RAW|PSA7|PSA8|PSA9|PSA10","precio":0,"moneda":"USD","url":""}]}`);
  return (Array.isArray(data.precios) ? data.precios : []).filter((p) => /^(RAW|PSA\d{1,2})$/.test(p?.nota) && num(p.precio) > 0 && trust(p.url, sources) && /^[A-Za-z]{3}$/.test(p.moneda || ''))
    .map((p) => ({ grade: p.nota, price: num(p.precio), currency: p.moneda.toUpperCase(), url: p.url }));
}

export async function advise(v, sig) {
  const { data, sources } = await askWeb(`Aconseja a un coleccionista si compra ya o espera a comprar ${what(v)}. Escribe en español de España, sin tecnicismos.
Estas son las cifras reales de hoy, en euros (null es que no hay dato): ${JSON.stringify(sig)}
Busca además noticias que muevan su precio: reimpresiones, rotación, escasez, subidas o caídas recientes. Usa solo lo que encuentres en los resultados.
La confianza es "alta" solo si las cifras y las noticias coinciden; con un único indicio es "baja". Nadie puede asegurar un precio futuro: no lo prometas. Si mejor_precio_confirmado es false, el mínimo puede ser de otro idioma o de una carta dañada: no lo presentes como chollo.
Responde solo con JSON: {"decision":"comprar|esperar|neutral","titulo":"máximo 6 palabras","motivo":"tres frases como mucho, con las cifras que más pesan","precio_objetivo":null,"confianza":"baja|media|alta"}`);
  return {
    decision: ['comprar', 'esperar'].includes(data.decision) ? data.decision : 'neutral', titulo: str(data.titulo, 80) || 'Sin señales claras', motivo: str(data.motivo, 700),
    precio_objetivo: num(data.precio_objetivo) > 0 ? num(data.precio_objetivo) : null, confianza: ['media', 'alta'].includes(data.confianza) ? data.confianza : 'baja',
    ia: true, sources: sources.filter((s) => norm(s.url)).slice(0, 4).map((s) => ({ url: s.url, title: str(s.title, 90) || host(s.url) })),
  };
}

export async function checkStock({ url, name }) {
  const { data, sources } = await askWeb(`Averigua si ahora mismo hay stock de este producto Pokémon${name ? `: "${name}"` : ''}${url ? `, en esta página de tienda: ${url}` : ', en tiendas que envíen a España'}.
Busca por la tienda y el nombre del producto. Solo vale lo que digan los resultados: si no lo aclaran, el stock es "?". Copia la url exacta del resultado.
Responde solo con JSON: {"producto":"nombre completo","stock":"si|no|?","precio":null,"moneda":"EUR","url":"","detalle":"una frase con lo que has visto"}`);
  const ok = trust(data.url, sources);
  return { name: str(data.producto, 120), stock: ok && ['si', 'no'].includes(data.stock) ? data.stock : '?', price: ok && num(data.precio) > 0 ? num(data.precio) : null, currency: /^[A-Z]{3}$/.test(data.moneda) ? data.moneda : 'EUR', url: ok ? data.url : null, detail: str(data.detalle, 240) };
}
