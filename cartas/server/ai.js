// Todo lo que usa Claude: identificar cartas, gradear fotos, aconsejar compra y buscar tiendas.
import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod';
import { config } from './config.js';
import { LANGS, UserError } from './items.js';

let client = null;
export const enabled = () => Boolean(client || config.anthropicKey);
export function useClient(c) { client = c; }
const api = () => {
  if (!enabled()) throw new UserError('Falta la clave de Claude (ANTHROPIC_API_KEY) en el servidor', 503);
  client ??= new Anthropic({ apiKey: config.anthropicKey });
  return client;
};

const image = (dataUrl) => {
  const m = String(dataUrl || '').match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!m) throw new UserError('La foto no es válida');
  return { type: 'image', source: { type: 'base64', media_type: m[1], data: m[2] } };
};

async function ask({ system, content, schema, effort }) {
  try {
    const res = await api().beta.messages.parse({
      model: config.claudeModel, max_tokens: 16000, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',
      system, messages: [{ role: 'user', content }],
      output_config: { effort, format: betaZodOutputFormat(schema) },
    });
    if (res.stop_reason !== 'end_turn' || !res.parsed_output) throw new UserError('La IA no ha podido responder. Inténtalo de nuevo.', 502);
    return res.parsed_output;
  } catch (e) { throw readable(e); }
}

function readable(e) {
  if (e instanceof UserError) return e;
  console.error('Claude:', e.status || '', e.message);
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) return new UserError('La clave de Claude no es válida', 502);
  if (e instanceof Anthropic.RateLimitError) return new UserError('Demasiadas consultas a la IA. Espera un minuto.', 429);
  if (e instanceof Anthropic.BadRequestError && /credit/i.test(e.message)) return new UserError('La cuenta de Claude se ha quedado sin saldo', 402);
  if (e instanceof Anthropic.APIConnectionError) return new UserError('No se pudo conectar con la IA', 502);
  return new UserError('La IA no ha podido responder. Inténtalo de nuevo.', 502);
}

// ---------- Identificar ----------
const LangCode = z.enum(Object.keys(LANGS));
const CardId = z.object({
  es_carta_pokemon: z.boolean(),
  nombre: z.string().describe('Nombre exactamente como está impreso en la carta, en su idioma'),
  nombre_ingles: z.string().describe('Nombre oficial en inglés'),
  numero: z.string().describe('Número de colección tal como está impreso, sin el total: "199" en "199/165". Vacío si no se lee'),
  total: z.string().describe('Total impreso: "165" en "199/165". Vacío si no hay'),
  idioma: LangCode.describe('Idioma en que está impresa la carta'),
});

export const identify = (photo) => ask({
  effort: 'low', schema: CardId,
  system: 'Identificas cartas del JCC Pokémon a partir de una foto. Lee solo lo que se ve impreso; si el número no se lee con claridad, déjalo vacío en vez de deducirlo.',
  content: [image(photo), { type: 'text', text: '¿Qué carta es?' }],
});

// ---------- Gradear ----------
const Sub = z.object({ nota: z.number().describe('De 1 a 10, admite medios puntos'), motivo: z.string().describe('Una frase con lo que se ve') });
export const Grading = z.object({
  foto_valida: z.boolean().describe('false si no se puede valorar la carta con estas fotos'),
  problema_foto: z.string().describe('Qué impide valorarla y cómo repetir la foto. Vacío si es válida'),
  carta: CardId,
  centrado_frontal: z.string().describe('izquierda/derecha y arriba/abajo, p. ej. "55/45 · 60/40"'),
  centrado_trasero: z.string().describe('Igual que el frontal. Vacío si no hay foto del reverso'),
  centrado: Sub, esquinas: Sub, bordes: Sub, superficie: Sub,
  defectos: z.array(z.object({
    lado: z.enum(['frontal', 'reverso']), zona: z.string(), gravedad: z.enum(['leve', 'media', 'grave']), descripcion: z.string(),
  })),
  probabilidades: z.array(z.object({ nota: z.number().int(), porcentaje: z.number() })).describe('Reparto de probabilidad entre notas PSA enteras; suma 100'),
  potencial: z.object({
    nota: z.number().int().describe('Mejor nota PSA realista si lo dudoso de las fotos resulta ser polvo, brillo o suciedad superficial y no daño'),
    explicacion: z.string().describe('De qué depende llegar a esa nota y qué comprobar a mano, en una o dos frases'),
  }),
  resumen: z.string().describe('Dos frases como mucho, dirigidas al dueño de la carta'),
});

const GRADER = `Valoras el estado de cartas Pokémon a partir de fotos y estimas qué nota daría PSA. Hablas en español de España, claro y directo, a alguien que está decidiendo si pagar por gradearla.

Referencia de centrado PSA (máximo admitido, frontal y reverso): 10 → 55/45 y 75/25; 9 → 60/40 y 90/10; 8 → 65/35 y 90/10; 7 → 70/30 y 90/10.

Cómo valorar:
- Mide el centrado comparando la anchura de los bordes opuestos. Descuenta la perspectiva si la foto está inclinada.
- Recorre las cuatro esquinas, los cuatro bordes y la superficie de cada lado antes de decidir. Un punto blanco en el reverso, una línea de impresión o un arañazo visible ya suelen impedir un 10.
- Distingue el daño real de reflejos, polvo, funda o ruido de la foto. Si no puedes distinguirlo, no lo pongas como defecto: ensancha el reparto de probabilidades y explícalo en "potencial".
- Los arañazos finos del holo, las ondulaciones y las marcas de presión casi nunca se ven en una foto. Por eso no des nunca más de un 60 % a la nota 10, y no más de un 40 % si falta el reverso.
- No sugieras recortar, pulir, repintar ni prensar la carta: PSA la rechazaría como alterada. Quitar polvo suelto con un paño de microfibra sí es aceptable.
- Si la imagen no es una carta Pokémon, está muy borrosa o la carta sale cortada, pon foto_valida en false.`;

export async function grade(photos) {
  const content = [];
  for (const [label, key] of [['Frontal', 'front'], ['Reverso', 'back'], ['Detalle 1', 'extra1'], ['Detalle 2', 'extra2']]) {
    if (photos[key]) content.push({ type: 'text', text: `${label}:` }, image(photos[key]));
  }
  if (!photos.front) throw new UserError('Falta la foto frontal');
  content.push({ type: 'text', text: photos.back ? 'Valora esta carta.' : 'Valora esta carta. No hay foto del reverso.' });
  return normalizeGrading(await ask({ system: GRADER, content, schema: Grading, effort: 'high' }), Boolean(photos.back));
}

const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
/** Asegura notas de 1 a 10, porcentajes que suman 100 y los topes que impone trabajar solo con fotos. */
export function normalizeGrading(g, hasBack) {
  const byGrade = new Map();
  for (const p of g.probabilidades) {
    const n = clamp(Math.round(p.nota), 1, 10);
    byGrade.set(n, (byGrade.get(n) || 0) + Math.max(0, p.porcentaje));
  }
  let sum = [...byGrade.values()].reduce((a, b) => a + b, 0);
  if (!sum) { byGrade.set(clamp(Math.round(Math.min(g.centrado.nota, g.esquinas.nota, g.bordes.nota, g.superficie.nota)), 1, 10), 1); sum = 1; }
  for (const [n, v] of byGrade) byGrade.set(n, (v / sum) * 100);
  const cap = hasBack ? 60 : 40;
  const ten = byGrade.get(10) || 0;
  if (ten > cap) { byGrade.set(10, cap); byGrade.set(9, (byGrade.get(9) || 0) + ten - cap); }
  const probabilidades = [...byGrade].map(([nota, v]) => ({ nota, porcentaje: Math.round(v) })).filter((p) => p.porcentaje > 0).sort((a, b) => b.nota - a.nota);
  const top = probabilidades.reduce((a, b) => (b.porcentaje > a.porcentaje ? b : a));
  const real = probabilidades.filter((p) => p.porcentaje >= 10);
  const sub = (s) => ({ ...s, nota: clamp(Math.round(s.nota * 2) / 2, 1, 10) });
  return {
    ...g, probabilidades, nota: top.nota, rango: [Math.min(top.nota, ...real.map((p) => p.nota)), Math.max(top.nota, ...real.map((p) => p.nota))],
    centrado: sub(g.centrado), esquinas: sub(g.esquinas), bordes: sub(g.bordes), superficie: sub(g.superficie),
    potencial: { ...g.potencial, nota: clamp(Math.round(g.potencial.nota), top.nota, 10) }, conReverso: hasBack,
  };
}

// ---------- Consejo de compra ----------
const Advice = z.object({
  decision: z.enum(['comprar', 'esperar', 'neutral']),
  titulo: z.string().describe('Máximo 6 palabras'),
  motivo: z.string().describe('Dos frases como mucho, citando las cifras que más pesan'),
  precio_objetivo: z.number().nullable().describe('Precio en euros al que compraría; null si recomiendas comprar ya'),
  confianza: z.enum(['baja', 'media', 'alta']),
});
export const advise = (view, sig) => ask({
  effort: 'medium', schema: Advice,
  system: `Aconsejas a un coleccionista de Pokémon si compra ya o espera. Escribes en español de España, sin tecnicismos.
Las ventas cerradas van en dólares y casi siempre son de la edición inglesa: úsalas para ver la tendencia, no para compararlas directamente con precios en euros.
Básate solo en las cifras que recibes: no añadas noticias, reimpresiones ni precios que no estén en los datos. null significa que no hay dato.
La confianza es "alta" solo si hay historial de 30 días y varias ofertas que coinciden; con un único indicio es "baja". Nadie puede asegurar un precio futuro: no lo prometas.
Si mejor_precio_confirmado es false, la oferta más barata puede ser de otro idioma o una carta dañada: no la presentes como chollo.`,
  content: JSON.stringify({
    articulo: view.name, expansion: view.setName, numero: view.number, tipo: view.kind === 'card' ? (view.grade === 'RAW' ? 'carta sin gradear' : view.grade.replace('PSA', 'carta PSA ')) : `producto sellado (${view.type})`,
    idioma: LANGS[view.lang], cifras_en_euros: sig,
  }),
}).then((a) => ({ ...a, precio_objetivo: a.precio_objetivo > 0 ? a.precio_objetivo : null, ia: true }));

// ---------- Buscar tiendas ----------
/** Devuelve solo URLs que el buscador ha encontrado de verdad (se leen de los resultados, no del texto del modelo). */
export async function findStores(name, lang) {
  const messages = [{ role: 'user', content: `Busca páginas de producto de tiendas online que envíen a España (código ${config.country}) y vendan este producto Pokémon sellado, en ${LANGS[lang]}: "${name}". Haz varias búsquedas con el nombre en inglés y en español. Interesan fichas de compra, no noticias, foros ni marketplaces de segunda mano.` }];
  const urls = new Map();
  try {
    for (let i = 0; i < 4; i++) {
      const res = await api().beta.messages.create({
        model: config.claudeModel, max_tokens: 16000, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default', output_config: { effort: 'low' }, messages,
        tools: [{
          type: 'web_search_20260318', name: 'web_search', max_uses: 5, allowed_callers: ['direct'],
          blocked_domains: ['ebay.es', 'ebay.com', 'cardmarket.com', 'wallapop.com', 'youtube.com', 'reddit.com', 'vinted.es'],
          user_location: { type: 'approximate', country: config.country },
        }],
      });
      for (const b of res.content) {
        if (b.type === 'web_search_tool_result' && Array.isArray(b.content)) for (const r of b.content) if (r.type === 'web_search_result') urls.set(r.url, r.title);
      }
      if (res.stop_reason !== 'pause_turn') break;
      messages.push({ role: 'assistant', content: res.content });
    }
  } catch (e) { throw readable(e); }
  return [...urls].map(([url, title]) => ({ url, title }));
}
