/**
 * Conversation store.
 *
 * Messages are kept in memory (bounded) so the API works with zero setup, and
 * mirrored to Supabase when SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY are set.
 */

const MAX_CONVERSATIONS = 200;
const MAX_MESSAGES_PER_CONVERSATION = 200;

function nowIso() {
  return new Date().toISOString();
}

export function createStore({ config, supabase, logger = console } = {}) {
  /** @type {Map<string, object>} */
  const conversations = new Map();
  let sequence = 0;

  function newConversationId() {
    sequence += 1;
    return `conv_${Date.now().toString(36)}${sequence.toString(36).padStart(2, '0')}${Math.random()
      .toString(36)
      .slice(2, 6)}`;
  }

  function evictOldest() {
    if (conversations.size <= MAX_CONVERSATIONS) return;
    const oldest = [...conversations.values()].sort((a, b) =>
      a.updatedAt.localeCompare(b.updatedAt),
    )[0];
    if (oldest) conversations.delete(oldest.id);
  }

  function createConversation({ channel = 'web', phone = null, title = null } = {}) {
    const timestamp = nowIso();
    const conversation = {
      id: newConversationId(),
      channel,
      phone,
      title: title || (phone ? `WhatsApp ${phone}` : 'New conversation'),
      createdAt: timestamp,
      updatedAt: timestamp,
      messages: [],
    };
    conversations.set(conversation.id, conversation);
    evictOldest();
    return conversation;
  }

  function getConversation(id) {
    return conversations.get(id) ?? null;
  }

  function findByPhone(phone) {
    for (const conversation of conversations.values()) {
      if (conversation.phone === phone) return conversation;
    }
    return null;
  }

  function getOrCreateForPhone(phone) {
    return findByPhone(phone) ?? createConversation({ channel: 'whatsapp', phone });
  }

  function appendMessage(conversationId, { role, content }) {
    const conversation = conversations.get(conversationId);
    if (!conversation) return null;

    const message = {
      id: `msg_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`,
      role,
      content,
      createdAt: nowIso(),
    };

    conversation.messages.push(message);
    if (conversation.messages.length > MAX_MESSAGES_PER_CONVERSATION) {
      conversation.messages.splice(
        0,
        conversation.messages.length - MAX_MESSAGES_PER_CONVERSATION,
      );
    }
    conversation.updatedAt = message.createdAt;

    if (supabase?.configured) {
      Promise.resolve(
        supabase.insertMessage({
          conversation_id: conversation.id,
          channel: conversation.channel,
          phone: conversation.phone,
          role,
          content,
          created_at: message.createdAt,
        }),
      ).catch((error) => logger.warn?.(`[store] persist failed: ${error.message}`));
    }

    return message;
  }

  function listConversations() {
    return [...conversations.values()]
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((conversation) => ({
        id: conversation.id,
        channel: conversation.channel,
        phone: conversation.phone,
        title: conversation.title,
        createdAt: conversation.createdAt,
        updatedAt: conversation.updatedAt,
        messageCount: conversation.messages.length,
      }));
  }

  function deleteConversation(id) {
    return conversations.delete(id);
  }

  function stats() {
    return {
      conversations: conversations.size,
      messages: [...conversations.values()].reduce(
        (total, conversation) => total + conversation.messages.length,
        0,
      ),
      storage: supabase?.configured ? 'memory+supabase' : 'memory',
    };
  }

  return {
    createConversation,
    getConversation,
    findByPhone,
    getOrCreateForPhone,
    appendMessage,
    listConversations,
    deleteConversation,
    stats,
  };
}
