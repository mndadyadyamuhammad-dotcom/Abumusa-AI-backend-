import path from 'node:path';
import { fileURLToPath } from 'node:url';

import express from 'express';
import cors from 'cors';

import { loadConfig, publicConfigSummary } from './config.js';
import { corsOptions } from './lib/cors.js';
import { ENDPOINTS, SERVICE_NAME, SERVICE_VERSION } from './lib/endpoints.js';
import { createRateLimiter } from './lib/rateLimit.js';
import { createChatRouter } from './routes/chat.js';
import { createConversationsRouter } from './routes/conversations.js';
import { createHealthRouter } from './routes/health.js';
import { createWhatsAppRouter } from './routes/whatsapp.js';
import { createStore } from './services/store.js';
import { createSupabaseClient } from './services/supabase.js';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.resolve(currentDir, '..', 'public');

/** Optional API-key gate, active only when API_KEY is set on the server. */
function apiKeyGuard(config) {
  return function guard(req, res, next) {
    if (!config.apiKey) return next();

    const headerKey = req.get('x-api-key');
    const bearer = req.get('authorization');
    const provided =
      headerKey || (bearer && bearer.toLowerCase().startsWith('bearer ') ? bearer.slice(7).trim() : '');

    if (provided && provided === config.apiKey) return next();

    return res.status(401).json({
      ok: false,
      error: {
        code: 'UNAUTHORIZED',
        message: 'Missing or invalid API key. Send it in the X-API-Key header.',
      },
    });
  };
}

/**
 * Build the Express application.
 * @param {{ config?: object, store?: object, supabase?: object }} [options]
 */
export function createApp(options = {}) {
  const config = options.config ?? loadConfig();
  const supabase = options.supabase ?? createSupabaseClient(config);
  const store = options.store ?? createStore({ config, supabase });

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', true);
  app.locals.config = config;
  app.locals.store = store;
  app.locals.supabase = supabase;

  // CORS first, so even error responses carry the right headers.
  app.use(cors(corsOptions(config)));

  // Keep the raw body for WhatsApp signature verification.
  app.use(
    express.json({
      limit: '1mb',
      verify: (req, res, buffer) => {
        req.rawBody = buffer;
      },
    }),
  );

  // Developer console (static, no build step). Does not affect / or /api.
  app.use('/console', express.static(publicDir, { extensions: ['html'] }));

  // Service information.
  app.get('/', (req, res) => {
    res.json({
      ok: true,
      service: SERVICE_NAME,
      version: SERVICE_VERSION,
      status: 'ok',
      health: '/health',
      api: '/api',
      console: '/console',
    });
  });

  app.get('/api', (req, res) => {
    res.json({
      ok: true,
      service: SERVICE_NAME,
      version: SERVICE_VERSION,
      endpoints: ENDPOINTS,
      configuration: publicConfigSummary(config),
    });
  });

  app.use('/health', createHealthRouter({ config, store }));
  app.use('/api/health', createHealthRouter({ config, store }));

  const guard = apiKeyGuard(config);
  app.use('/api', createRateLimiter({ windowMs: 60_000, max: config.limits.chatPerMinute }));
  app.use('/api', guard, createChatRouter({ config, store }));
  app.use('/api', guard, createConversationsRouter({ store }));

  // WhatsApp webhook: short path for Meta, plus an API alias.
  app.use('/webhook', createWhatsAppRouter({ config, store }));
  app.use('/api/whatsapp', createWhatsAppRouter({ config, store }));

  app.use((req, res) => {
    res.status(404).json({
      ok: false,
      error: {
        code: 'NOT_FOUND',
        message: `No route for ${req.method} ${req.originalUrl}. See GET /api for the endpoint list.`,
      },
    });
  });

  // eslint-disable-next-line no-unused-vars
  app.use((error, req, res, next) => {
    const status = error.status || (error.type === 'entity.parse.failed' ? 400 : 500);
    const code = error.code || (status === 400 ? 'BAD_REQUEST' : 'INTERNAL_ERROR');
    if (status >= 500) console.error('[error]', error.message);

    const message =
      status >= 500 && !error.expose ? 'Unexpected server error.' : error.message;

    res.status(status).json({
      ok: false,
      error: {
        code,
        message,
        ...(error.details !== undefined ? { details: error.details } : {}),
      },
    });
  });

  return app;
}
