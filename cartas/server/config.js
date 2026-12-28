// Toda la configuración sale de variables de entorno (ver .env.example).
const env = process.env;

export const config = {
  port: Number(env.PORT) || 3000,
  production: env.NODE_ENV === 'production',
  databaseUrl: env.DATABASE_URL || '',
  dataDir: env.DATA_DIR || './data/pglite',
  appPassword: env.APP_PASSWORD || '',

  anthropicKey: env.ANTHROPIC_API_KEY || '',
  claudeModel: env.CLAUDE_MODEL || 'claude-opus-5-6',

  ebayId: env.EBAY_CLIENT_ID || '',
  ebaySecret: env.EBAY_CLIENT_SECRET || '',
  ebayMarketplace: env.EBAY_MARKETPLACE || 'EBAY_ES',
  ebayDailyLimit: Number(env.EBAY_DAILY_LIMIT) || 5000,

  pptKey: env.POKEMON_PRICE_TRACKER_KEY || '',

  country: env.COUNTRY || 'ES',
  postalCode: env.POSTAL_CODE || '28001',
  pushContact: env.PUSH_CONTACT || env.RENDER_EXTERNAL_URL || 'https://example.com',

  refreshMs: 5 * 60_000,
};
