/**
 * Meta WhatsApp Cloud API client.
 * The access token never leaves the server.
 */

export function isWhatsAppConfigured(config) {
  return Boolean(config.whatsapp.token && config.whatsapp.phoneNumberId);
}

/**
 * Send a plain text WhatsApp message.
 * @param {{ config: object, to: string, text: string }} params
 */
export async function sendTextMessage({ config, to, text }) {
  if (!isWhatsAppConfigured(config)) {
    const error = new Error(
      'WhatsApp sending is not configured. Add WHATSAPP_TOKEN and WHATSAPP_PHONE_NUMBER_ID to the backend environment.',
    );
    error.status = 503;
    error.code = 'WHATSAPP_NOT_CONFIGURED';
    error.expose = true;
    throw error;
  }

  const url = `https://graph.facebook.com/${config.whatsapp.apiVersion}/${config.whatsapp.phoneNumberId}/messages`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20_000);

  let response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.whatsapp.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to,
        type: 'text',
        text: { preview_url: false, body: text.slice(0, 4096) },
      }),
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }

  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const error = new Error(
      `WhatsApp API error (HTTP ${response.status}): ${payload?.error?.message ?? 'unknown error'}`,
    );
    error.status = 502;
    error.code = 'WHATSAPP_SEND_FAILED';
    error.expose = true;
    throw error;
  }

  return payload;
}

/**
 * Extract inbound text messages from a Meta webhook payload.
 * @returns {Array<{ from: string, text: string, messageId: string, timestamp: string }>}
 */
export function extractIncomingMessages(payload) {
  const results = [];
  const entries = Array.isArray(payload?.entry) ? payload.entry : [];

  for (const entry of entries) {
    const changes = Array.isArray(entry?.changes) ? entry.changes : [];
    for (const change of changes) {
      const value = change?.value;
      const messages = Array.isArray(value?.messages) ? value.messages : [];
      for (const message of messages) {
        const from = message?.from;
        if (!from) continue;
        const text =
          message?.text?.body ??
          message?.button?.text ??
          message?.interactive?.button_reply?.title ??
          '';
        results.push({
          from,
          text: String(text),
          messageId: message?.id ?? '',
          timestamp: message?.timestamp ?? '',
        });
      }
    }
  }

  return results;
}
