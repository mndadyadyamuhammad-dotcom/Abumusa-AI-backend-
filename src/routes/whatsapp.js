import crypto from 'node:crypto';
import { Router } from 'express';
import { generateReply } from '../services/gemini.js';
import { extractIncomingMessages, sendTextMessage } from '../services/whatsapp.js';

function signatureIsValid({ config, rawBody, signature }) {
  // Signature checking is opt-in: enable it by setting WHATSAPP_APP_SECRET.
  if (!config.whatsapp.appSecret) return true;
  if (!signature || !rawBody) return false;

  const expected = `sha256=${crypto
    .createHmac('sha256', config.whatsapp.appSecret)
    .update(rawBody)
    .digest('hex')}`;
  const expectedBuffer = Buffer.from(expected, 'utf8');
  const receivedBuffer = Buffer.from(String(signature), 'utf8');
  if (expectedBuffer.length !== receivedBuffer.length) return false;
  return crypto.timingSafeEqual(expectedBuffer, receivedBuffer);
}

async function processIncomingMessages({ config, store, messages, logger }) {
  for (const incoming of messages) {
    const conversation = store.getOrCreateForPhone(incoming.from);
    const text = incoming.text.trim();

    if (!text) {
      await sendTextMessage({
        config,
        to: incoming.from,
        text: 'Please send a text message so I can help you.',
      }).catch((error) => logger.error?.(`[whatsapp] send failed: ${error.message}`));
      continue;
    }

    const priorMessages = conversation.messages
      .slice(-20)
      .map(({ role, content }) => ({ role, content }));

    let replyText;
    try {
      const result = await generateReply({
        config,
        messages: [...priorMessages, { role: 'user', content: text }],
      });
      replyText = result.text;
    } catch (error) {
      logger.error?.(`[whatsapp] AI reply failed: ${error.message}`);
      replyText =
        'Sorry, the AI assistant is unavailable right now. Please try again in a moment.';
    }

    store.appendMessage(conversation.id, { role: 'user', content: text });
    store.appendMessage(conversation.id, { role: 'assistant', content: replyText });

    await sendTextMessage({ config, to: incoming.from, text: replyText }).catch((error) =>
      logger.error?.(`[whatsapp] send failed: ${error.message}`),
    );
  }
}

/**
 * Meta WhatsApp Cloud API webhook.
 *  GET  /webhook -> hub.challenge verification
 *  POST /webhook -> inbound messages, answered by Gemini
 */
export function createWhatsAppRouter({ config, store, logger = console }) {
  const router = Router();

  router.get('/', (req, res) => {
    const mode = req.query['hub.mode'];
    const token = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];

    if (mode !== 'subscribe') {
      return res.status(400).json({
        ok: false,
        error: { code: 'INVALID_VERIFY_REQUEST', message: 'Expected hub.mode=subscribe.' },
      });
    }
    if (!config.whatsapp.verifyToken) {
      return res.status(503).json({
        ok: false,
        error: {
          code: 'WHATSAPP_VERIFY_TOKEN_NOT_CONFIGURED',
          message:
            'Set WHATSAPP_VERIFY_TOKEN on the server before verifying the webhook with Meta.',
        },
      });
    }
    if (token !== config.whatsapp.verifyToken) {
      return res.status(403).json({
        ok: false,
        error: { code: 'INVALID_VERIFY_TOKEN', message: 'hub.verify_token does not match.' },
      });
    }

    return res.type('text/plain').send(String(challenge ?? ''));
  });

  router.get('/status', (req, res) => {
    res.json({
      ok: true,
      webhook: {
        verificationPath: 'GET /webhook',
        messagesPath: 'POST /webhook',
        verifyTokenConfigured: Boolean(config.whatsapp.verifyToken),
        sendConfigured: Boolean(config.whatsapp.token && config.whatsapp.phoneNumberId),
        signatureVerification: config.whatsapp.appSecret ? 'enabled' : 'disabled',
        apiVersion: config.whatsapp.apiVersion,
      },
    });
  });

  router.post('/', (req, res) => {
    if (
      !signatureIsValid({
        config,
        rawBody: req.rawBody,
        signature: req.get('x-hub-signature-256'),
      })
    ) {
      return res.status(401).json({
        ok: false,
        error: { code: 'INVALID_SIGNATURE', message: 'x-hub-signature-256 verification failed.' },
      });
    }

    // Acknowledge immediately so Meta does not retry, then answer asynchronously.
    res.status(200).json({ ok: true, received: true });

    const messages = extractIncomingMessages(req.body);
    if (messages.length > 0) {
      processIncomingMessages({ config, store, messages, logger }).catch((error) =>
        logger.error?.(`[whatsapp] processing failed: ${error.message}`),
      );
    }
  });

  return router;
}
