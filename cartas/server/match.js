// Reglas que deciden si un anuncio corresponde de verdad a lo que se busca.
// Es preferible descartar un anuncio dudoso que enseñar un "chollo" que no es la carta.
const fold = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

const FAKE = /\b(proxy|proxies|orica|custom|fake|falsa?|replica|reprint|fan ?art|digital|metal card|carta de metal|metalica|gold metal|sticker|pegatina|jumbo|poster|lamina|art card|unofficial|no oficial|download)\b/;
const LOT = /\b(choose|you pick|pick your|elige|elegir|a elegir|selecciona|lote?s?|bundle of|complete set|set completo|full set|mystery|sorpresa|repack|playset|auswahl|aussuchen|au choix|a scelta|coleccion completa)\b/;
const OTHER_GRADERS = /\b(bgs|beckett|cgc|sgc|pca|graad|ace|ccc|aigrading|tag|psg|ap|gsg|mga|egs|getgraded|graded gem|cga|dcg|ars|pg)\s*\.?\s*(gem\s*(mint|mt)\s*|mint\s*|pristine\s*|grade\s*)?(10|[1-9])([.,]5)?\b/;
const PSA = /\bpsa\s*-?\s*(?:grade\s*|nota\s*)?(?:gem[\s-]*(?:mint|mt)\s*|mint\s*|nm-?mt\s*)?(10|[1-9](?:[.,]5)?)\b/g;
const PSA_WISH = /\b(potencial|potential|posible|possible|candidat[eoa]s?|ready|worthy|like|para|for|not|no|sin|regrade|crack(ed)?|contender|quality|calidad)\s*(a\s*|de\s*|un\s*)?psa\b|\bpsa\s*(10|9)?\s*(\?|ready|worthy|potential|potencial|candidat|quality|contender)/;

export const LANG_WORDS = {
  es: /\b(espanol(a)?|spanish|castellano|esp|spa)\b/, 'es-mx': /\b(latino|latam|latinoamerica(no)?)\b/,
  en: /\b(ingles(a)?|english|eng|englisch|anglais|inglese)\b/,
  ja: /\b(japan(ese)?|japones(a)?|jap|jpn?|japanisch|japonais(e)?|giapponese)\b/,
  fr: /\b(french|frances(a)?|francais(e)?|vf|fra?|franzosisch|francese)\b/, de: /\b(german|aleman(a)?|deutsch|ger|allemand|tedesc[oa])\b/,
  it: /\b(italian(o|a)?|ita|italien(ne)?|italienisch)\b/, pt: /\b(portugues(e|a)?)\b/, 'pt-br': /\b(brazil(ian)?|brasil(eno|eiro)?)\b/,
  ko: /\b(korean?|coreano|coreana|kor|koreanisch|coreen(ne)?)\b/,
  'zh-tw': /\b(traditional chinese|chino tradicional|t-?chinese|taiwan(ese)?)\b/,
  'zh-cn': /\b(simplified chinese|s-?chinese|chino simplificado|chinese|chino|chn)\b/,
  nl: /\b(dutch|neerlandes|holandes|nederlands)\b/, pl: /\b(polish|polaco|polski)\b/, ru: /\b(russian|ruso|rusa)\b/,
  id: /\b(indonesian?|indonesio)\b/, th: /\b(thai(land)?|tailandes)\b/,
};
/** 'yes' = el título dice ese idioma · 'no' = dice otro · 'unknown' = no dice nada */
export function langMatch(title, lang) {
  const t = fold(title);
  if (LANG_WORDS[lang]?.test(t)) return 'yes';
  const other = Object.entries(LANG_WORDS).some(([l, re]) => l !== lang && re.test(t));
  if (other) return 'no';
  return 'unknown';
}

export function psaGrade(title) {
  const t = fold(title);
  if (PSA_WISH.test(t)) return null;
  const grades = [...t.matchAll(PSA)].map((m) => m[1].replace(',', '.'));
  return grades.length && grades.every((g) => g === grades[0]) ? grades[0] : null;
}

const cjk = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\u0e00-\u0e7f]/;
const words = (s) => fold(s).replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').filter(Boolean);
function hasName(title, name) {
  if (!name) return false;
  if (cjk.test(name)) return title.replace(/\s/g, '').includes(name.replace(/\s/g, ''));
  const t = new Set(words(title));
  return words(name).every((w) => t.has(w) || (w === 'and' || w === 'y'));
}

export function numberRegex(localId) {
  const m = String(localId).match(/^([a-z]*)0*(\d+)([a-z]*)$/i);
  if (!m) return null;
  return new RegExp(`(^|[^a-z0-9])${m[1].toLowerCase()}0*${m[2]}${m[3].toLowerCase()}(?![a-z0-9])`, 'i');
}

/** @returns {{ok:boolean, doubts?:string[], why?:string}} doubts = lo que el título no confirma */
export function matchCard(title, { names, number, total, setNames = [], grade, lang, conditionId }) {
  const t = fold(title);
  if (FAKE.test(t)) return { ok: false, why: 'réplica o producto no oficial' };
  if (LOT.test(t)) return { ok: false, why: 'lote o "elige tu carta"' };
  if (!names.some((n) => hasName(title, n))) return { ok: false, why: 'otro nombre' };
  // El número debe aparecer fuera de "PSA 10" para no confundir la nota con el número de carta.
  const re = numberRegex(number);
  if (re && !re.test(t.replace(PSA, ' '))) return { ok: false, why: 'otro número' };

  // "4/102" y "4/130" son cartas distintas aunque compartan nombre y número.
  const n = String(number).match(/\d+/)?.[0];
  const totals = n ? [...t.matchAll(new RegExp(`(?:^|[^0-9])0*${Number(n)}\\s*/\\s*[a-z]*0*(\\d+)`, 'g'))].map((m) => Number(m[1])) : [];
  if (total && totals.length && !totals.includes(Number(total))) return { ok: false, why: 'otra expansión' };
  const setOk = (total && totals.includes(Number(total))) || setNames.some((s) => hasName(title, s));

  const g = psaGrade(title);
  if (grade === 'RAW') {
    if (String(conditionId) === '2750' || g || OTHER_GRADERS.test(t)) return { ok: false, why: 'está gradeada' };
  } else if (g !== grade.slice(3)) return { ok: false, why: 'otra nota' };

  const l = langMatch(title, lang);
  if (l === 'no') return { ok: false, why: 'otro idioma' };
  // Un anuncio sin idioma se da por inglés; para el resto, sin confirmar.
  const doubts = [];
  if (l !== 'yes' && lang !== 'en') doubts.push('idioma');
  if (!setOk) doubts.push('expansión');
  return { ok: true, doubts };
}

const SEALED_BAD = /\b(empty|vaci[oa]s?|leer|vide|box only|solo caja|sin sobres|no boosters?|opened|abiert[oa]s?|code cards?|codes?|codigos?|sleeves?|fundas?|acrylic|acrilic[oa]|protector|display case|vitrina|dice|dados|coin|moneda|binder|playmat|tapete|promo card|carta promo|only promo|insert|wrapper|art set|damaged|danad[oa])\b/;
const STOP = new Set(['pokemon', 'pokémon', 'the', 'of', 'and', 'tcg', 'box', 'collection', 'booster', 'premium', 'ultra', 'elite', 'trainer', 'tin', 'pack', 'display']);
const TYPE_RE = {
  etb: /\b(etb|elite trainer|trainer box|entrenador elite|elite entrenador|top[- ]trainer|dresseur d.?elite|allenatore fuoriclasse|caja (de )?elite)\b/,
  upc: /\b(upc|spc|(ultra|super)[- ]?premium)\b/,
  display: /\b(display|booster box|caja (de )?(36|30|18|20|24)?\s*(sobres|boosters?)|bundle|36 (sobres|boosters?))\b/,
  tin: /\b(tins?|latas?)\b/, blister: /\bblisters?\b/, sobre: /\b(booster|sobres?|packs?|buste|bustina)\b/,
};
const BIG_BOX = /\b(etb|elite trainer|display|booster box|booster bundle|upc|ultra premium|tins?|collection|coleccion|case)\b/;

export function matchSealed(title, { name, type, lang }) {
  const t = fold(title);
  if (FAKE.test(t) || SEALED_BAD.test(t)) return { ok: false, why: 'no es el producto sellado' };
  if (TYPE_RE[type] && !TYPE_RE[type].test(t)) return { ok: false, why: 'otro tipo de producto' };
  if (type === 'sobre' && BIG_BOX.test(t)) return { ok: false, why: 'otro tipo de producto' };
  if (type !== 'display' && /\b(case|caja) (de |of )?\d+|\b\d+\s*x\b|\bx\s*(?!1\b)\d+\b|\blote\b|\blot\b/.test(t)) return { ok: false, why: 'lote' };
  const tw = new Set(words(title));
  const key = words(name).filter((w) => !STOP.has(w));
  const hit = key.filter((w) => tw.has(w)).length;
  if (key.length && hit / key.length < 0.75) return { ok: false, why: 'otro nombre' };
  const l = langMatch(title, lang);
  if (l === 'no') return { ok: false, why: 'otro idioma' };
  return { ok: true, doubts: l === 'yes' || lang === 'en' ? [] : ['idioma'] };
}

/** Texto de búsqueda sin signos que eBay interpreta como operadores. */
export const normalizeForQuery = (s) => String(s).replace(/[()",*+\-:&]/g, ' ').replace(/\s+/g, ' ').trim();
