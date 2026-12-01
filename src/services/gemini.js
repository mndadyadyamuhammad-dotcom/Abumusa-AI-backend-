/**
 * Gemini integration.
 *
 * The API key lives only in this process (GEMINI_API_KEY) and is sent to
 * Google over HTTPS - it is never returned to a browser or a WhatsApp user.
 */

const GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/models';

export class GeminiNotConfiguredError extends Error {
  constructor() {
    super(
      'The AI service is not configured on the server yet. Add GEMINI_API_KEY to the backend environment variables.',
    );
    this.status = 503;
    this.code = 'GEMINI_NOT_CONFIGURED';
    this.expose = true;
  }
}

export class GeminiRequestError extends Error {
  constructor(message, status = 502, details) {
    super(message);
    this.status = status;
    this.code = 'GEMINI_REQUEST_FAILED';
    this.expose = true;
    if (details !== undefined) this.details = details;
  }
}

export function isGeminiConfigured(config) {
  return Boolean(config.gemini.apiKey);
}

function toGeminiContents(messages) {
  const contents = [];
  for (const message of messages) {
    const text = typeof message?.content === 'string' ? message.content.trim() : '';
    if (!text) continue;
    const role = message.role === 'assistant' || message.role === 'model' ? 'model' : 'user';
    contents.push({ role, parts: [{ text }] });
  }
  return contents;
}

function extractText(data) {
  const parts = data?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return '';
  return parts
    .map((part) => (typeof part?.text === 'string' ? part.text : ''))
    .join('')
    .trim();
}

/**
 * Generate an assistant reply.
 * @param {{ config: object, messages: Array<{role: string, content: string}>, systemPrompt?: string }} params
 * @returns {Promise<{ text: string, model: string, usage: object | null, finishReason: string | null }>}
 */
export async function generateReply({ config, messages, systemPrompt }) {
  if (!isGeminiConfigured(config)) throw new GeminiNotConfiguredError();

  const contents = toGeminiContents(messages);
  if (contents.length === 0) throw new GeminiRequestError('No message content to send.', 400);

  const url = `${GEMINI_BASE_URL}/${encodeURIComponent(config.gemini.model)}:generateContent`;
  const body = {
    contents,
    systemInstruction: { parts: [{ text: systemPrompt || config.gemini.systemPrompt }] },
    generationConfig: {
      temperature: config.gemini.temperature,
      maxOutputTokens: config.gemini.maxOutputTokens,
    },
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.gemini.timeoutMs);

  let response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': config.gemini.apiKey,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (error) {
    if (error.name === 'AbortError') {
      throw new GeminiRequestError('The AI service took too long to respond. Please try again.', 504);
    }
    throw new GeminiRequestError(`Could not reach the AI service: ${error.message}`, 502);
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    const raw = await response.text().catch(() => '');
    let providerMessage = raw.slice(0, 500);
    try {
      providerMessage = JSON.parse(raw)?.error?.message ?? providerMessage;
    } catch {
      /* keep raw text */
    }

    if (response.status === 400 || response.status === 404) {
      throw new GeminiRequestError(
        `Gemini rejected the request (model "${config.gemini.model}"): ${providerMessage || 'bad request'}`,
        502,
      );
    }
    if (response.status === 401 || response.status === 403) {
      throw new GeminiRequestError(
        'The server GEMINI_API_KEY is invalid or lacks access to this model.',
        503,
      );
    }
    if (response.status === 429) {
      throw new GeminiRequestError(
        'Gemini rate limit or quota reached. Please try again shortly.',
        429,
      );
    }
    throw new GeminiRequestError(
      `Gemini returned HTTP ${response.status}. ${providerMessage || ''}`.trim(),
      502,
    );
  }

  const data = await response.json().catch(() => null);
  const text = extractText(data);
  if (!text) {
    const reason = data?.candidates?.[0]?.finishReason;
    throw new GeminiRequestError(
      reason === 'SAFETY' || reason === 'PROHIBITED_CONTENT'
        ? 'The AI declined to answer that request.'
        : 'The AI service returned an empty response. Please try rephrasing.',
      502,
    );
  }

  return {
    text,
    model: data?.modelVersion || config.gemini.model,
    usage: data?.usageMetadata ?? null,
    finishReason: data?.candidates?.[0]?.finishReason ?? null,
  };
}
