# Abumusa AI Backend - API Reference

Base URL (replace with your live deployment URL):

```
https://YOUR-APP-URL
```

All request and response bodies are **JSON** (`Content-Type: application/json`).
There are **no secrets in the frontend** - the Gemini key, Meta WhatsApp token and
Supabase key stay in the server environment variables.

---

## 1. Endpoint overview

| # | Method | Path | Purpose | Auth |
|---|--------|------|---------|------|
| 1 | `GET` | `/health` | Health check + which integrations are configured | none |
| 2 | `GET` | `/api` | Machine-readable endpoint list and config summary | none |
| 3 | `POST` | `/api/chat` | Send a message to the AI assistant, get its reply | optional `X-API-Key` |
| 4 | `GET` | `/api/conversations` | List conversations (newest first) | optional `X-API-Key` |
| 5 | `POST` | `/api/conversations` | Create an empty conversation | optional `X-API-Key` |
| 6 | `GET` | `/api/conversations/:id` | One conversation with all messages | optional `X-API-Key` |
| 7 | `DELETE` | `/api/conversations/:id` | Delete a conversation | optional `X-API-Key` |
| 8 | `GET` | `/webhook` | Meta WhatsApp verification handshake | `hub.verify_token` |
| 9 | `POST` | `/webhook` | Incoming WhatsApp messages (answered by Gemini) | optional `X-Hub-Signature-256` |

`/api/health` is an alias of `/health`, and `/api/whatsapp` is an alias of `/webhook`
(useful if a platform only proxies `/api/*`).

### Headers

| Header | When | Value |
|--------|------|-------|
| `Content-Type` | every `POST` | `application/json` |
| `X-API-Key` | only if you set `API_KEY` on the server | the same value |
| `X-Hub-Signature-256` | Meta -> backend only | added by Meta, verified when `WHATSAPP_APP_SECRET` is set |

Do **not** put `GEMINI_API_KEY` or WhatsApp tokens in the frontend. They are not
accepted from clients and are never returned by any endpoint.

### CORS

CORS is already enabled for all endpoints.

- Default (`CORS_ORIGINS` unset or `*`): every origin is allowed -
  `Access-Control-Allow-Origin: *`, methods `GET, POST, DELETE, OPTIONS`,
  headers `Content-Type, Authorization, X-API-Key`, preflight cached 24h.
- To lock it down, set `CORS_ORIGINS` to a comma separated list, e.g.
  `CORS_ORIGINS=https://myapp.example.com,https://staging.example.com`.

Because the frontend runs inside a WebView, requests may arrive with an `Origin`
of `null` or with no `Origin` header; both are accepted.

---

## 2. `GET /health` - health check

Request: no body, no headers.

```bash
curl -s https://YOUR-APP-URL/health
```

Response `200`:

```json
{
  "ok": true,
  "status": "ok",
  "service": "Abumusa AI WhatsApp Assistant Backend",
  "version": "1.0.0",
  "environment": "production",
  "uptimeSeconds": 42,
  "timestamp": "2026-12-01T10:00:00.000Z",
  "checks": {
    "server": "ok",
    "gemini": "configured",
    "geminiModel": "gemini-2.5-flash",
    "whatsapp": "configured",
    "whatsappWebhookVerifyToken": "configured",
    "supabase": "not_configured",
    "corsOrigins": "all_origins",
    "apiKeyProtected": false
  },
  "integrations": {
    "gemini": "configured",
    "whatsapp": "configured",
    "supabase": "not_configured"
  },
  "storage": { "conversations": 0, "messages": 0, "storage": "memory" },
  "endpoints": {
    "info": "GET /api",
    "chat": "POST /api/chat",
    "conversations": "GET /api/conversations",
    "whatsappWebhook": "GET|POST /webhook"
  }
}
```

`checks.*` and `integrations.*` values are `ok`, `configured` or `not_configured` - never the secret itself.
`integrations` is the grouped view of the three external services and is what a frontend can use to warn
about a missing key before the first chat request.

---

## 3. `POST /api/chat` - talk to the AI assistant

Request body:

| Field | Type | Required | Notes |
|-------|------|----------|-------|
| `message` | string | yes | 1 - 4000 characters |
| `conversationId` | string | no | Continue an existing conversation |
| `history` | array | no | `[{ "role": "user"\|"assistant", "content": "..." }]`, last 20 used |
| `systemPrompt` | string | no | Override the assistant persona (max 2000 chars) |

```bash
curl -s -X POST https://YOUR-APP-URL/api/chat \
  -H "Content-Type: application/json" \
  -d '{"message":"Hello, who are you?"}'
```

Response `200`:

```json
{
  "ok": true,
  "reply": "I am Abumusa AI, your WhatsApp assistant. How can I help you today?",
  "conversationId": "conv_m0k2x1a3bz9f",
  "model": "gemini-2.5-flash",
  "usage": { "promptTokenCount": 24, "candidatesTokenCount": 18, "totalTokenCount": 42 },
  "latencyMs": 912,
  "timestamp": "2026-12-01T10:00:05.000Z"
}
```

Send `conversationId` back on the next request to keep context:

```json
{ "message": "And what can you do?", "conversationId": "conv_m0k2x1a3bz9f" }
```

### Chat error responses

| Status | `error.code` | Meaning |
|--------|--------------|---------|
| `400` | `MISSING_MESSAGE` | `message` missing or empty |
| `400` | `MESSAGE_TOO_LONG` | over 4000 characters |
| `400` | `INVALID_CONVERSATION_ID` | wrong type |
| `404` | `CONVERSATION_NOT_FOUND` | unknown `conversationId` (omit it to start fresh) |
| `429` | `RATE_LIMITED` / `GEMINI_REQUEST_FAILED` | too many requests / Gemini quota |
| `503` | `GEMINI_NOT_CONFIGURED` | server has no `GEMINI_API_KEY` yet |
| `502` | `GEMINI_REQUEST_FAILED` | Gemini rejected or failed the request |

Error shape:

```json
{ "ok": false, "error": { "code": "MISSING_MESSAGE", "message": "Request body must include a non-empty \"message\" string." } }
```

---

## 4. Conversation endpoints

`GET /api/conversations`

```json
{
  "ok": true,
  "count": 1,
  "conversations": [
    {
      "id": "conv_m0k2x1a3bz9f",
      "channel": "web",
      "phone": null,
      "title": "New conversation",
      "createdAt": "2026-12-01T10:00:00.000Z",
      "updatedAt": "2026-12-01T10:00:05.000Z",
      "messageCount": 2
    }
  ]
}
```

`POST /api/conversations` - body `{ "title": "Support chat", "channel": "web" }` (both optional) -> `201`

`GET /api/conversations/:id` - full conversation including `messages` array:

```json
{
  "ok": true,
  "conversation": {
    "id": "conv_m0k2x1a3bz9f",
    "channel": "web",
    "phone": null,
    "title": "New conversation",
    "createdAt": "2026-12-01T10:00:00.000Z",
    "updatedAt": "2026-12-01T10:00:05.000Z",
    "messages": [
      { "id": "msg_1", "role": "user", "content": "Hello", "createdAt": "2026-12-01T10:00:04.000Z" },
      { "id": "msg_2", "role": "assistant", "content": "Hi! How can I help?", "createdAt": "2026-12-01T10:00:05.000Z" }
    ]
  }
}
```

`DELETE /api/conversations/:id` -> `{ "ok": true, "deleted": true, "id": "conv_..." }`

---

## 5. WhatsApp webhook (Meta Cloud API)

1. Meta app -> WhatsApp -> Configuration -> Callback URL: `https://YOUR-APP-URL/webhook`
2. Verify token: the value of `WHATSAPP_VERIFY_TOKEN` on the server.
3. Subscribe to the `messages` field.

Verification handshake (`GET /webhook?hub.mode=subscribe&hub.verify_token=...&hub.challenge=123`)
returns the challenge as `text/plain` with `200`, or `403` for a wrong token.

Inbound messages (`POST /webhook`) are acknowledged with `200 {"ok":true,"received":true}`
immediately; the reply is generated by Gemini and sent back through the Cloud API.

`GET /webhook/status` shows whether sending/verification/signature checks are configured.

---

## 6. Complete frontend example (vanilla HTML + CSS + JS)

Copy this into your WebCode Android project. It only changes how your page talks to
the API - your existing design and styles stay untouched.

```html
<!-- Optional: a minimal chat UI. Keep your own markup and just reuse the JS below. -->
<div id="chat-log" class="chat-log"></div>
<form id="chat-form" class="chat-form">
  <input id="chat-input" type="text" placeholder="Write a message..." autocomplete="off" />
  <button id="chat-send" type="submit">Send</button>
</form>
<p id="status" class="status">Checking backend...</p>
```

```javascript
// ---------------------------------------------------------------------------
// 1. Configuration: only the public backend URL. No API keys here!
// ---------------------------------------------------------------------------
const API_BASE_URL = 'https://YOUR-APP-URL'; // e.g. https://abumusa-ai.up.railway.app

let conversationId = null; // remembered so the AI keeps context

// ---------------------------------------------------------------------------
// 2. Helper: JSON fetch with CORS-friendly headers and readable errors
// ---------------------------------------------------------------------------
async function apiRequest(path, { method = 'GET', body } = {}) {
  const response = await fetch(API_BASE_URL + path, {
    method,
    mode: 'cors',
    cache: 'no-store',
    headers: {
      Accept: 'application/json',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      // If you set API_KEY on the server, uncomment and use the same value:
      // 'X-API-Key': 'YOUR_PUBLIC_KEY',
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });

  const text = await response.text();
  let data;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    throw new Error('Unexpected non-JSON response from the backend.');
  }

  if (!response.ok || data.ok === false) {
    const message = data?.error?.message || `Request failed (HTTP ${response.status})`;
    const error = new Error(message);
    error.status = response.status;
    error.code = data?.error?.code;
    throw error;
  }

  return data;
}

// ---------------------------------------------------------------------------
// 3. Health check - call this once when the page loads
// ---------------------------------------------------------------------------
async function checkHealth() {
  const statusEl = document.getElementById('status');
  try {
    const health = await apiRequest('/health');
    const gemini = health.checks?.gemini ?? 'unknown';
    statusEl.textContent =
      'Backend ' + health.status + ' | AI: ' + gemini + ' | v' + health.version;
    statusEl.dataset.state = 'ok';
    return health;
  } catch (error) {
    statusEl.textContent = 'Backend unreachable: ' + error.message;
    statusEl.dataset.state = 'error';
    return null;
  }
}

// ---------------------------------------------------------------------------
// 4. Send a chat message and render the reply
// ---------------------------------------------------------------------------
async function sendMessage(message) {
  const log = document.getElementById('chat-log');

  const userBubble = document.createElement('div');
  userBubble.className = 'bubble user';
  userBubble.textContent = message;
  log.appendChild(userBubble);

  const aiBubble = document.createElement('div');
  aiBubble.className = 'bubble ai';
  aiBubble.textContent = '...';
  log.appendChild(aiBubble);
  log.scrollTop = log.scrollHeight;

  try {
    const data = await apiRequest('/api/chat', {
      method: 'POST',
      body: { message, conversationId },
    });
    conversationId = data.conversationId; // keep context for the next turn
    aiBubble.textContent = data.reply;
    return data;
  } catch (error) {
    aiBubble.textContent =
      error.status === 503
        ? 'The AI is not configured on the server yet (GEMINI_API_KEY missing).'
        : 'Error: ' + error.message;
    aiBubble.dataset.state = 'error';
    return null;
  } finally {
    log.scrollTop = log.scrollHeight;
  }
}

// ---------------------------------------------------------------------------
// 5. Wire up the page
// ---------------------------------------------------------------------------
document.getElementById('chat-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const input = document.getElementById('chat-input');
  const button = document.getElementById('chat-send');
  const message = input.value.trim();
  if (!message) return;

  input.value = '';
  button.disabled = true;
  try {
    await sendMessage(message);
  } finally {
    button.disabled = false;
    input.focus();
  }
});

// Minimal styles - delete these if your design already styles the chat.
const style = document.createElement('style');
style.textContent = `
  .chat-log { display: flex; flex-direction: column; gap: 8px; max-height: 60vh; overflow-y: auto; }
  .bubble { padding: 10px 14px; border-radius: 14px; max-width: 80%; white-space: pre-wrap; }
  .bubble.user { align-self: flex-end; background: #22c55e; color: #04210f; }
  .bubble.ai { align-self: flex-start; background: #1e293b; color: #e2e8f0; }
  .bubble[data-state="error"] { background: #7f1d1d; color: #fecaca; }
  .chat-form { display: flex; gap: 8px; margin-top: 12px; }
  .chat-form input { flex: 1; padding: 10px 12px; border-radius: 8px; border: 1px solid #475569; }
  .chat-form button { padding: 10px 18px; border: 0; border-radius: 8px; background: #22c55e; color: #04210f; font-weight: 600; }
  .status { font-size: 12px; opacity: 0.75; margin-top: 8px; }
`;
document.head.appendChild(style);

checkHealth();
```

### Minimal version (just the two calls you really need)

```javascript
const API_BASE_URL = 'https://YOUR-APP-URL';

// Health check
const health = await fetch(API_BASE_URL + '/health').then((r) => r.json());
console.log('backend:', health.status, 'ai:', health.checks.gemini);

// Chat
const chat = await fetch(API_BASE_URL + '/api/chat', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ message: 'Hello!' }),
}).then((r) => r.json());

console.log(chat.reply);
```

---

## 7. Server-side secrets

Set these in the backend environment (never in the HTML/JS):

| Variable | Needed for | Notes |
|----------|-----------|-------|
| `GEMINI_API_KEY` | AI replies | Google AI Studio key |
| `GEMINI_MODEL` | AI replies | default `gemini-2.5-flash` |
| `WHATSAPP_TOKEN` | sending WhatsApp messages | Meta Cloud API access token |
| `WHATSAPP_PHONE_NUMBER_ID` | sending WhatsApp messages | from Meta app dashboard |
| `WHATSAPP_VERIFY_TOKEN` | webhook verification | any random string you also type into Meta |
| `WHATSAPP_APP_SECRET` | webhook signature check | optional but recommended |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | message persistence | optional |
| `CORS_ORIGINS` | locking CORS down | default `*` |
| `API_KEY` | protecting `/api/*` | optional; leave empty for a public frontend |
| `PORT` | server port | provided by the host |

Rotating a key is a server-side change only - no frontend update needed.

---

## 8. Quick self-test checklist

```bash
curl -i https://YOUR-APP-URL/health
curl -i -X OPTIONS https://YOUR-APP-URL/api/chat \
  -H "Origin: https://example.com" \
  -H "Access-Control-Request-Method: POST" \
  -H "Access-Control-Request-Headers: content-type"
curl -i -X POST https://YOUR-APP-URL/api/chat \
  -H "Content-Type: application/json" -d '{"message":"Hello"}'
```

You should see `200` for health, `204` with `access-control-allow-origin` for the
preflight, and `200` with a `reply` for the chat (or `503 GEMINI_NOT_CONFIGURED`
until the key is added).
