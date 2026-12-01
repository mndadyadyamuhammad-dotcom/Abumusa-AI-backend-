import { Router } from 'express';
import { generateReply } from '../services/gemini.js';
import { asyncHandler, httpError } from '../lib/httpError.js';

function normalizeHistory(history) {
  if (!Array.isArray(history)) return [];
  return history
    .filter((entry) => entry && typeof entry.content === 'string' && entry.content.trim())
    .map((entry) => ({
      role: entry.role === 'assistant' || entry.role === 'model' ? 'assistant' : 'user',
      content: entry.content.trim(),
    }))
    .slice(-20);
}

/**
 * POST /api/chat
 * Body: { message: string, conversationId?: string, history?: Array<{role, content}>, systemPrompt?: string }
 */
export function createChatRouter({ config, store }) {
  const router = Router();

  router.post(
    '/chat',
    asyncHandler(async (req, res) => {
      const body = req.body ?? {};
      const { message, conversationId, history, systemPrompt } = body;

      if (typeof message !== 'string' || !message.trim()) {
        throw httpError(
          400,
          'MISSING_MESSAGE',
          'Request body must include a non-empty "message" string.',
        );
      }

      const text = message.trim();
      if (text.length > config.limits.maxMessageChars) {
        throw httpError(
          400,
          'MESSAGE_TOO_LONG',
          `"message" must be at most ${config.limits.maxMessageChars} characters.`,
        );
      }

      if (systemPrompt !== undefined && typeof systemPrompt !== 'string') {
        throw httpError(400, 'INVALID_SYSTEM_PROMPT', '"systemPrompt" must be a string.');
      }
      if (typeof systemPrompt === 'string' && systemPrompt.length > 2000) {
        throw httpError(400, 'INVALID_SYSTEM_PROMPT', '"systemPrompt" is too long (max 2000).');
      }

      let conversation;
      if (conversationId !== undefined && conversationId !== null && conversationId !== '') {
        if (typeof conversationId !== 'string') {
          throw httpError(400, 'INVALID_CONVERSATION_ID', '"conversationId" must be a string.');
        }
        conversation = store.getConversation(conversationId);
        if (!conversation) {
          throw httpError(
            404,
            'CONVERSATION_NOT_FOUND',
            `No conversation found with id "${conversationId}". Omit conversationId to start a new one.`,
          );
        }
      } else {
        conversation = store.createConversation({ channel: 'web' });
      }

      const priorMessages = Array.isArray(history)
        ? normalizeHistory(history)
        : conversation.messages.slice(-20).map(({ role, content }) => ({ role, content }));

      const startedAt = Date.now();
      const result = await generateReply({
        config,
        messages: [...priorMessages, { role: 'user', content: text }],
        systemPrompt:
          typeof systemPrompt === 'string' && systemPrompt.trim() ? systemPrompt.trim() : undefined,
      });

      store.appendMessage(conversation.id, { role: 'user', content: text });
      store.appendMessage(conversation.id, { role: 'assistant', content: result.text });

      res.json({
        ok: true,
        reply: result.text,
        conversationId: conversation.id,
        model: result.model,
        usage: result.usage,
        latencyMs: Date.now() - startedAt,
        timestamp: new Date().toISOString(),
      });
    }),
  );

  return router;
}
