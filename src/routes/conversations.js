import { Router } from 'express';
import { httpError } from '../lib/httpError.js';

export function createConversationsRouter({ store }) {
  const router = Router();

  router.get('/conversations', (req, res) => {
    const conversations = store.listConversations();
    res.json({ ok: true, count: conversations.length, conversations });
  });

  router.post('/conversations', (req, res) => {
    const { title, channel } = req.body ?? {};
    if (title !== undefined && typeof title !== 'string') {
      throw httpError(400, 'INVALID_TITLE', '"title" must be a string.');
    }
    const conversation = store.createConversation({
      channel: typeof channel === 'string' && channel.trim() ? channel.trim() : 'web',
      title: typeof title === 'string' && title.trim() ? title.trim() : null,
    });
    res.status(201).json({
      ok: true,
      conversation: {
        id: conversation.id,
        channel: conversation.channel,
        phone: conversation.phone,
        title: conversation.title,
        createdAt: conversation.createdAt,
        updatedAt: conversation.updatedAt,
        messageCount: conversation.messages.length,
      },
    });
  });

  router.get('/conversations/:id', (req, res) => {
    const conversation = store.getConversation(req.params.id);
    if (!conversation) {
      throw httpError(404, 'CONVERSATION_NOT_FOUND', `No conversation found with id "${req.params.id}".`);
    }
    res.json({ ok: true, conversation });
  });

  router.delete('/conversations/:id', (req, res) => {
    const deleted = store.deleteConversation(req.params.id);
    if (!deleted) {
      throw httpError(404, 'CONVERSATION_NOT_FOUND', `No conversation found with id "${req.params.id}".`);
    }
    res.json({ ok: true, deleted: true, id: req.params.id });
  });

  return router;
}
