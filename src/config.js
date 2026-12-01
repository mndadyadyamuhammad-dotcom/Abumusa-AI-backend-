/**
 * Central configuration.
 *
 * Every secret (Gemini API key, Meta WhatsApp credentials, Supabase keys)
 * is read from server-side environment variables only. Nothing here is ever
 * sent to a browser: see `publicConfigSummary()` which exposes booleans only.
 */

export const DEFAULT_SYSTEM_PROMPT = [
  'You are Abumusa AI, a helpful WhatsApp assistant.',
  'Answer in the same language the user writes in (Arabic or English).',
  'Keep replies short, friendly and practical - they are read on a phone.',
  'If you do not know something, say so instead of inventing an answer.',
].join(' ');

function toNumber(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function parseOrigins(raw) {
  const value = String(raw ?? '').trim();
  if (!value || value === '*') return '*';
  return value
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
}

/**
 * Build the runtime configuration.
 * @param {Record<string, string | undefined>} [env]
 */
export function loadConfig(env = process.env) {
  return {
    serviceName: 'Abumusa AI WhatsApp Assistant Backend',
    version: '1.0.0',
    nodeEnv: env.NODE_ENV || 'development',
    port: toNumber(env.PORT, 3000),
    host: env.HOST || '0.0.0.0',

    cors: {
      origins: parseOrigins(env.CORS_ORIGINS),
    },

    // Optional shared secret for server-to-server use of /api/*.
    // Left empty by default so a static HTML/CSS/JS frontend can call the API.
    apiKey: env.API_KEY || '',

    gemini: {
      apiKey: env.GEMINI_API_KEY || '',
      model: env.GEMINI_MODEL || 'gemini-2.5-flash',
      systemPrompt: env.AI_SYSTEM_PROMPT || DEFAULT_SYSTEM_PROMPT,
      temperature: toNumber(env.AI_TEMPERATURE, 0.7),
      maxOutputTokens: toNumber(env.AI_MAX_OUTPUT_TOKENS, 1024),
      timeoutMs: toNumber(env.AI_TIMEOUT_MS, 25000),
    },

    whatsapp: {
      token: env.WHATSAPP_TOKEN || env.WHATSAPP_ACCESS_TOKEN || '',
      phoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID || '',
      verifyToken: env.WHATSAPP_VERIFY_TOKEN || '',
      appSecret: env.WHATSAPP_APP_SECRET || '',
      apiVersion: env.WHATSAPP_API_VERSION || 'v21.0',
    },

    supabase: {
      url: (env.SUPABASE_URL || '').replace(/\/+$/, ''),
      key: env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_KEY || '',
      messagesTable: env.SUPABASE_MESSAGES_TABLE || 'messages',
    },

    limits: {
      chatPerMinute: toNumber(env.RATE_LIMIT_PER_MINUTE, 60),
      maxMessageChars: toNumber(env.MAX_MESSAGE_CHARS, 4000),
    },
  };
}

/** Safe, secret-free description of what is configured. */
export function publicConfigSummary(config) {
  return {
    gemini: config.gemini.apiKey ? 'configured' : 'not_configured',
    geminiModel: config.gemini.model,
    whatsapp: config.whatsapp.token && config.whatsapp.phoneNumberId ? 'configured' : 'not_configured',
    whatsappWebhookVerifyToken: config.whatsapp.verifyToken ? 'configured' : 'not_configured',
    supabase: config.supabase.url && config.supabase.key ? 'configured' : 'not_configured',
    corsOrigins: config.cors.origins === '*' ? 'all_origins' : config.cors.origins.length,
    apiKeyProtected: Boolean(config.apiKey),
  };
}
