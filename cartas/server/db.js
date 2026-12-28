// Con DATABASE_URL usa PostgreSQL; sin ella, PGlite (PostgreSQL embebido) en DATA_DIR.
import fs from 'node:fs';
import path from 'node:path';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS kv (
  key        TEXT PRIMARY KEY,
  value      JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS watches (
  item_key     TEXT PRIMARY KEY,
  name         TEXT NOT NULL,
  detail       TEXT,
  image        TEXT,
  target_price NUMERIC,
  notify_stock BOOLEAN NOT NULL DEFAULT TRUE,
  in_stock     BOOLEAN,
  last_price   NUMERIC,
  refreshed_at TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS price_points (
  id       BIGSERIAL PRIMARY KEY,
  item_key TEXT NOT NULL,
  source   TEXT NOT NULL,
  price    NUMERIC NOT NULL,
  at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS price_points_item ON price_points(item_key, source, at);
CREATE TABLE IF NOT EXISTS sealed_daily (
  day    DATE PRIMARY KEY,
  prices JSONB NOT NULL
);
CREATE TABLE IF NOT EXISTS store_links (
  id         SERIAL PRIMARY KEY,
  item_key   TEXT,
  url        TEXT NOT NULL,
  title      TEXT,
  store      TEXT NOT NULL,
  price      NUMERIC,
  currency   TEXT,
  stock      TEXT NOT NULL DEFAULT 'unknown',
  known_stock TEXT,
  error      TEXT,
  checked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS push_subs (
  endpoint   TEXT PRIMARY KEY,
  sub        JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS alerts (
  id    SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  body  TEXT NOT NULL,
  url   TEXT,
  at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS gradings (
  id     SERIAL PRIMARY KEY,
  result JSONB NOT NULL,
  thumb  BYTEA,
  at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS album_cards (
  id       SERIAL PRIMARY KEY,
  lang     TEXT NOT NULL,
  set_id   TEXT NOT NULL,
  set_name TEXT NOT NULL,
  card_id  TEXT NOT NULL,
  local_id TEXT NOT NULL,
  name     TEXT NOT NULL,
  photo    BYTEA NOT NULL,
  at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (lang, card_id)
)`;

export async function openDb({ databaseUrl, dataDir } = {}) {
  let db;
  if (databaseUrl) {
    const { default: pg } = await import('pg');
    const local = /localhost|127\.0\.0\.1/.test(databaseUrl) || process.env.PGSSL === 'disable';
    let pool = new pg.Pool({ connectionString: databaseUrl, ssl: local ? false : { rejectUnauthorized: false }, max: 8 });
    try {
      await pool.query('SELECT 1');
    } catch (e) {
      // Algunas URLs internas (p. ej. Render) no admiten SSL.
      if (local || !/ssl/i.test(e.message)) throw e;
      await pool.end().catch(() => {});
      pool = new pg.Pool({ connectionString: databaseUrl, ssl: false, max: 8 });
      await pool.query('SELECT 1');
    }
    db = {
      query: async (sql, params = []) => (await pool.query(sql, params)).rows,
      close: () => pool.end(),
    };
  } else {
    const { PGlite } = await import('@electric-sql/pglite');
    let target;
    if (dataDir !== 'memory') {
      target = path.resolve(dataDir);
      fs.mkdirSync(target, { recursive: true });
    }
    const pgl = target ? new PGlite(target) : new PGlite();
    await pgl.waitReady;
    db = {
      query: async (sql, params = []) => (await pgl.query(sql, params)).rows,
      close: () => pgl.close(),
    };
  }
  for (const stmt of SCHEMA.split(';').map((s) => s.trim()).filter(Boolean)) await db.query(stmt);

  db.getKv = async (key) => (await db.query('SELECT value FROM kv WHERE key=$1', [key]))[0]?.value;
  db.setKv = (key, value) => db.query(
    `INSERT INTO kv(key, value) VALUES($1, $2::jsonb)
     ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value, updated_at=now()`, [key, JSON.stringify(value)]);
  return db;
}
