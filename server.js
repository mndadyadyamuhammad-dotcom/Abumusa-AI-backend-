import { createApp } from './src/app.js';
import { loadConfig, publicConfigSummary } from './src/config.js';

const config = loadConfig();
const app = createApp({ config });

const server = app.listen(config.port, config.host, () => {
  console.log(`[abumusa-ai] listening on http://${config.host}:${config.port}`);
  console.log(`[abumusa-ai] health check: http://${config.host}:${config.port}/health`);
  console.log(`[abumusa-ai] integrations: ${JSON.stringify(publicConfigSummary(config))}`);
  if (!config.gemini.apiKey) {
    console.warn('[abumusa-ai] GEMINI_API_KEY is not set - /api/chat will answer 503 until it is.');
  }
});

function shutdown(signal) {
  console.log(`[abumusa-ai] ${signal} received, shutting down`);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 10_000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

export { app, server };
