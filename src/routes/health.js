import { Router } from 'express';
import { publicConfigSummary } from '../config.js';

/** Simple, dependency-free health check: no external calls, always fast. */
export function createHealthRouter({ config, store }) {
  const router = Router();

  router.get('/', (req, res) => {
    const summary = publicConfigSummary(config);
    res.json({
      ok: true,
      status: 'ok',
      service: config.serviceName,
      version: config.version,
      environment: config.nodeEnv,
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
      checks: {
        server: 'ok',
        ...summary,
      },
      // Grouped, secret-free view of the external integrations.
      integrations: {
        gemini: summary.gemini,
        whatsapp: summary.whatsapp,
        supabase: summary.supabase,
      },
      storage: store?.stats?.() ?? null,
      endpoints: {
        info: 'GET /api',
        chat: 'POST /api/chat',
        conversations: 'GET /api/conversations',
        whatsappWebhook: 'GET|POST /webhook',
      },
    });
  });

  return router;
}
