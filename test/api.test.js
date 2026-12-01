import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';

let server;
let baseUrl;

before(async () => {
  const config = loadConfig({
    NODE_ENV: 'test',
    GEMINI_API_KEY: '',
    WHATSAPP_VERIFY_TOKEN: 'test-verify-token',
    WHATSAPP_TOKEN: '',
    WHATSAPP_PHONE_NUMBER_ID: '',
    CORS_ORIGINS: '*',
    API_KEY: '',
  });
  const app = createApp({ config });
  // Bind like the real server (0.0.0.0) so the test exercises the same stack.
  server = app.listen(0, '0.0.0.0');
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://0.0.0.0:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

describe('health check', () => {
  it('returns status ok and never leaks secrets', async () => {
    const response = await fetch(`${baseUrl}/health`);
    assert.equal(response.status, 200);

    const body = await response.json();
    assert.equal(body.status, 'ok');
    assert.equal(body.ok, true);
    assert.equal(body.checks.server, 'ok');
    assert.equal(body.checks.gemini, 'not_configured');
    assert.equal(body.checks.whatsapp, 'not_configured');
    assert.equal(body.integrations.gemini, 'not_configured');
    assert.equal(body.integrations.whatsapp, 'not_configured');
    assert.equal(body.integrations.supabase, 'not_configured');

    const serialized = JSON.stringify(body);
    assert.ok(!serialized.includes('test-verify-token'), 'verify token must not be exposed');
    assert.ok(
      !/"(apiKey|token|secret|password)"/i.test(serialized),
      'no raw secret field should be exposed',
    );
  });

  it('is also available under /api/health', async () => {
    const response = await fetch(`${baseUrl}/api/health`);
    assert.equal(response.status, 200);
    assert.equal((await response.json()).status, 'ok');
  });
});

describe('service info', () => {
  it('lists endpoints at GET /api', async () => {
    const response = await fetch(`${baseUrl}/api`);
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.ok(Array.isArray(body.endpoints) && body.endpoints.length > 0);
    assert.ok(body.endpoints.some((entry) => entry.path === '/api/chat'));
    assert.equal(body.configuration.gemini, 'not_configured');
  });

  it('returns JSON 404 for unknown routes', async () => {
    const response = await fetch(`${baseUrl}/does-not-exist`);
    assert.equal(response.status, 404);
    assert.equal((await response.json()).error.code, 'NOT_FOUND');
  });
});

describe('CORS', () => {
  it('answers preflight for a cross-origin frontend', async () => {
    const response = await fetch(`${baseUrl}/api/chat`, {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://frontend.example.com',
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'content-type',
      },
    });
    assert.equal(response.status, 204);
    assert.equal(response.headers.get('access-control-allow-origin'), '*');
    assert.match(response.headers.get('access-control-allow-methods') ?? '', /POST/);
    assert.match(response.headers.get('access-control-allow-headers') ?? '', /content-type/i);
  });

  it('adds CORS headers to normal GET responses', async () => {
    const response = await fetch(`${baseUrl}/health`, {
      headers: { Origin: 'https://frontend.example.com' },
    });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('access-control-allow-origin'), '*');
  });

  it('restricts origins when CORS_ORIGINS lists them', async () => {
    const restrictedConfig = loadConfig({
      NODE_ENV: 'test',
      CORS_ORIGINS: 'https://allowed.example.com',
      GEMINI_API_KEY: '',
    });
    const restrictedApp = createApp({ config: restrictedConfig });
    const restrictedServer = restrictedApp.listen(0, '0.0.0.0');
    await new Promise((resolve) => restrictedServer.once('listening', resolve));
    const restrictedUrl = `http://0.0.0.0:${restrictedServer.address().port}`;

    try {
      const allowed = await fetch(`${restrictedUrl}/health`, {
        headers: { Origin: 'https://allowed.example.com' },
      });
      assert.equal(allowed.headers.get('access-control-allow-origin'), 'https://allowed.example.com');

      const blocked = await fetch(`${restrictedUrl}/health`, {
        headers: { Origin: 'https://blocked.example.com' },
      });
      assert.equal(blocked.headers.get('access-control-allow-origin'), null);
    } finally {
      await new Promise((resolve) => restrictedServer.close(resolve));
    }
  });
});

describe('POST /api/chat', () => {
  it('rejects a request without a message', async () => {
    const response = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(response.status, 400);
    const body = await response.json();
    assert.equal(body.ok, false);
    assert.equal(body.error.code, 'MISSING_MESSAGE');
  });

  it('rejects malformed JSON with a 400', async () => {
    const response = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{not json',
    });
    assert.equal(response.status, 400);
  });

  it('returns 503 with a clear code when GEMINI_API_KEY is missing', async () => {
    const response = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Hello' }),
    });
    assert.equal(response.status, 503);
    const body = await response.json();
    assert.equal(body.error.code, 'GEMINI_NOT_CONFIGURED');
    assert.ok(!JSON.stringify(body).toLowerCase().includes('gsk_'));
  });
});

describe('conversations', () => {
  it('creates, lists, reads and deletes a conversation', async () => {
    const created = await fetch(`${baseUrl}/api/conversations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Smoke test' }),
    });
    assert.equal(created.status, 201);
    const { conversation } = await created.json();
    assert.ok(conversation.id.startsWith('conv_'));

    const list = await fetch(`${baseUrl}/api/conversations`);
    const listBody = await list.json();
    assert.ok(listBody.conversations.some((entry) => entry.id === conversation.id));

    const single = await fetch(`${baseUrl}/api/conversations/${conversation.id}`);
    assert.equal(single.status, 200);
    assert.equal((await single.json()).conversation.title, 'Smoke test');

    const removed = await fetch(`${baseUrl}/api/conversations/${conversation.id}`, {
      method: 'DELETE',
    });
    assert.equal(removed.status, 200);
    assert.equal((await removed.json()).deleted, true);

    const missing = await fetch(`${baseUrl}/api/conversations/${conversation.id}`);
    assert.equal(missing.status, 404);
    assert.equal((await missing.json()).error.code, 'CONVERSATION_NOT_FOUND');
  });
});

describe('WhatsApp webhook', () => {
  it('rejects a wrong verify token', async () => {
    const url = `${baseUrl}/webhook?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=123`;
    const response = await fetch(url);
    assert.equal(response.status, 403);
    assert.equal((await response.json()).error.code, 'INVALID_VERIFY_TOKEN');
  });

  it('returns the hub challenge for the configured token', async () => {
    const url = `${baseUrl}/webhook?hub.mode=subscribe&hub.verify_token=test-verify-token&hub.challenge=challenge-42`;
    const response = await fetch(url);
    assert.equal(response.status, 200);
    assert.equal(await response.text(), 'challenge-42');
  });

  it('acknowledges inbound message payloads with 200', async () => {
    const response = await fetch(`${baseUrl}/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        object: 'whatsapp_business_account',
        entry: [
          {
            changes: [
              {
                value: {
                  messages: [
                    { from: '966500000000', id: 'wamid.TEST', timestamp: '1', text: { body: 'Hi' } },
                  ],
                },
              },
            ],
          },
        ],
      }),
    });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true, received: true });
  });

  it('exposes webhook status without secrets', async () => {
    const response = await fetch(`${baseUrl}/webhook/status`);
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.webhook.verifyTokenConfigured, true);
    assert.equal(body.webhook.sendConfigured, false);
    assert.ok(!JSON.stringify(body).includes('test-verify-token'));
  });
});
