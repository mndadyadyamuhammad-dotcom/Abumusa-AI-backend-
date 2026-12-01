# Abumusa-AI-backend-
Backend development for Abumusa AI – Node.js, Express, Supabase and Gemini AI integration.

A production-ready HTTP backend for the Abumusa AI WhatsApp assistant, ready to be
called from an external HTML/CSS/JavaScript frontend (for example a page running in
the WebCode Android app). Secrets stay on the server; the frontend only needs the
public HTTPS base URL.

- **Full API reference and frontend examples:** [`API.md`](./API.md)
- **Health check:** `GET /health`
- **AI chat for your frontend:** `POST /api/chat`
- **WhatsApp webhook:** `GET|POST /webhook`

## Endpoints

| Method | Path | Purpose |
|--------|------|---------|
| `GET` | `/health` (alias `/api/health`) | Health check + integration status |
| `GET` | `/api` | Endpoint list and configuration summary |
| `POST` | `/api/chat` | Ask the Gemini-powered assistant |
| `GET` | `/api/conversations` | List conversations |
| `POST` | `/api/conversations` | Create a conversation |
| `GET` | `/api/conversations/:id` | Conversation with messages |
| `DELETE` | `/api/conversations/:id` | Delete a conversation |
| `GET` | `/webhook` | Meta WhatsApp webhook verification |
| `POST` | `/webhook` | Incoming WhatsApp messages |

CORS is enabled for every endpoint (`CORS_ORIGINS=*` by default, or a comma
separated allow-list).

## Run locally

```bash
npm install
cp .env.example .env      # fill in your keys, or leave empty to test without them
npm start                 # http://localhost:3000
npm test                  # smoke tests
```

Open `http://localhost:3000/console` for a small built-in API test page, and
`http://localhost:3000/health` for the health check.

## Environment variables

All secrets are read from server-side environment variables only:

| Variable | Purpose |
|----------|---------|
| `GEMINI_API_KEY` | Gemini API key for AI replies |
| `GEMINI_MODEL` | Model name, default `gemini-2.5-flash` |
| `WHATSAPP_TOKEN` | Meta WhatsApp Cloud API access token |
| `WHATSAPP_PHONE_NUMBER_ID` | Meta phone number id |
| `WHATSAPP_VERIFY_TOKEN` | Webhook verification token |
| `WHATSAPP_APP_SECRET` | Optional webhook signature verification |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Optional message persistence |
| `CORS_ORIGINS` | `*` or a comma separated list of allowed origins |
| `API_KEY` | Optional shared key for `/api/*` |
| `PORT` | Port to listen on (provided by the host) |

The server starts and serves `/health` even when keys are missing; `/api/chat`
answers `503 GEMINI_NOT_CONFIGURED` until `GEMINI_API_KEY` is set.

## Project structure

```
server.js                 entry point (0.0.0.0 + process.env.PORT)
src/app.js                Express app, CORS, routing, error handling
src/config.js             env-driven configuration (secrets never serialized)
src/lib/                  cors options, rate limiter, http errors, endpoint list
src/routes/               health, chat, conversations, whatsapp webhook
src/services/             gemini, whatsapp cloud api, supabase, conversation store
public/index.html         static API test console at /console
test/api.test.js          smoke tests (node --test)
API.md                    full API reference + fetch example
```

## Notes

- `public/index.html` is a diagnostic console served at `/console`. It is not your
  app frontend and does not modify it.
- Conversation history is kept in memory (bounded) and mirrored to Supabase when
  Supabase variables are configured.
