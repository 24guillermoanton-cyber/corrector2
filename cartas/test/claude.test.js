// Versión que vive dentro de Claude: lo que decide si un precio o una nota se enseñan.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

// Los módulos del navegador importan ficheros hermanos que se juntan al montar la app.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cartalab-'));
fs.writeFileSync(path.join(dir, 'package.json'), '{"type":"module"}');
execFileSync(process.execPath, [path.join(import.meta.dirname, '../claude/construir.mjs'), dir, '--solo-codigo']);
const load = (f) => import(pathToFileURL(path.join(dir, 'js', f)));
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

const DATA = {
  'n-es': { s: [['sv03.5', '151', 165]], c: { 'sv03.5': [['199', 'Charizard ex'], ['001', 'Bulbasaur']] } },
  'n-en': { s: [['sv03.5', '151', 165], ['base1', 'Base Set', 102]], c: { 'sv03.5': [['199', 'Charizard ex'], ['001', 'Bulbasaur']], base1: [['4', 'Charizard'], ['99', 'Porygon2']] } },
  ids: { rar: ['Rare'], ids: { 'sv03.5-199': [1, 0, 2], 'sv03.5-001': [2, 0, 5], 'base1-4': [3, 0, 2], 'base1-99': [0, 0, 1] } },
  precios: { at: '2026-12-28T02:41:38+0100', p: { 1: [200, 340, 300, 350, 310], 2: [0.02, 0.1, 0.1, 0.1, 0.1, 0.1, 0.5, 0.4, 0.4, 0.4], 3: [80, 0, 0, 0, 0, 90, 400, 0, 0, 380] } },
  sellado: [[10, 'Prismatic Evolutions 10 Elite Trainer Box Case', 'etb', '2025-01-01'], [11, 'Prismatic Evolutions Elite Trainer Box', 'etb', '2025-01-01']],
};
globalThis.fetch = async (u) => { const d = DATA[u.match(/d\/(.+)\.json/)[1]]; return { ok: Boolean(d), status: d ? 200 : 404, json: async () => d }; };

test('busca por nombre, número y total, y completa en inglés lo no traducido', async () => {
  const d = await load('datos.js');
  assert.deepEqual((await d.searchCards('es', 'charizard 199/165')).map((c) => [c.id, c.price]), [['sv03.5-199', 340]]);
  assert.deepEqual((await d.searchCards('es', 'charizard')).map((c) => c.id), ['base1-4', 'sv03.5-199']);
  assert.equal((await d.searchCards('es', 'porygon2'))[0].id, 'base1-99');
  assert.equal((await d.searchSealed('prismatic etb'))[0].id, 11);
  assert.deepEqual((await d.candidates({ idioma: 'es', nombre: 'Mal leído', nombre_ingles: '', numero: '199', total: '165' })).map((c) => c.id), ['sv03.5-199']);
});
test('la carta que solo existe en brillo usa el precio de brillo', async () => {
  const d = await load('datos.js');
  assert.equal((await d.getItem('card:es:base1-4:RAW')).cm.trend, 400);
  const b = await d.getItem('card:es:sv03.5-001:RAW');
  assert.equal(b.cm.trend, 0.1); assert.equal(b.cm.reverse.trend, 0.5);
});
test('un enlace que no salió en la búsqueda no se acepta', async () => {
  const { trust, readJson } = await load('ia.js');
  const src = [{ url: 'https://www.tienda.es/etb/' }];
  assert.equal(trust('https://tienda.es/etb?x=1', src), 'si');
  assert.equal(trust('https://tienda.es/otra', src), 'web');
  assert.equal(trust('https://inventada.es/etb', src), null);
  assert.equal(trust('javascript:alert(1)', src), null);
  assert.deepEqual(readJson('Miro {varias} tiendas.\n```json\n{"a":{"b":1}}\n```'), { a: { b: 1 } });
});
test('la nota se limita a lo que una foto permite saber', async () => {
  const { normalizeGrading } = await load('ia.js');
  const s = { nota: 9.2, motivo: '' };
  const g = normalizeGrading({ centrado: s, esquinas: s, bordes: s, superficie: s, probabilidades: [{ nota: 10, porcentaje: 95 }, { nota: 9, porcentaje: 5 }], carta: {}, potencial: { nota: 10 } }, false);
  assert.equal(g.nota, 9); assert.equal(g.probabilidades.find((p) => p.nota === 10).porcentaje, 40); assert.equal(g.centrado.nota, 9);
  assert.throws(() => normalizeGrading({ centrado: s }, true), /a medias/);
});
