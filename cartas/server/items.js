// Clave de artículo: "card:<idioma>:<id TCGdex>:<nota>" o "sealed:<idioma>:<idProduct Cardmarket>".
export const LANGS = {
  es: 'Español', en: 'Inglés', ja: 'Japonés', fr: 'Francés', de: 'Alemán', it: 'Italiano', pt: 'Portugués',
  'pt-br': 'Portugués (Brasil)', 'es-mx': 'Español (Latinoamérica)', ko: 'Coreano',
  'zh-tw': 'Chino tradicional', 'zh-cn': 'Chino simplificado', nl: 'Neerlandés', pl: 'Polaco',
  ru: 'Ruso', id: 'Indonesio', th: 'Tailandés',
};
export const GRADES = ['RAW', 'PSA10', 'PSA9', 'PSA8', 'PSA7', 'PSA6', 'PSA5', 'PSA4', 'PSA3', 'PSA2', 'PSA1'];

export class UserError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

export function parseKey(key) {
  const p = String(key || '').split(':');
  if (p[0] === 'card' && p.length === 4 && LANGS[p[1]] && /^[\w.\-!?+%]{1,60}$/.test(p[2]) && GRADES.includes(p[3])) {
    return { kind: 'card', lang: p[1], ref: p[2], grade: p[3], key };
  }
  if (p[0] === 'sealed' && p.length === 3 && LANGS[p[1]] && /^\d{1,9}$/.test(p[2])) {
    return { kind: 'sealed', lang: p[1], ref: Number(p[2]), grade: null, key };
  }
  throw new UserError('Artículo no válido');
}
