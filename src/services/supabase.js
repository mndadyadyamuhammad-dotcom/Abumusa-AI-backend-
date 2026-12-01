/**
 * Optional Supabase persistence using the PostgREST HTTP API.
 * Enabled only when SUPABASE_URL and a server-side key are present.
 * Failures are logged and never break a chat request.
 */

export function createSupabaseClient(config, logger = console) {
  const { url, key, messagesTable } = config.supabase;
  const configured = Boolean(url && key);

  const headers = configured
    ? {
        apikey: key,
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
      }
    : {};

  async function insertMessage(row) {
    if (!configured) return { skipped: true };

    try {
      const response = await fetch(`${url}/rest/v1/${messagesTable}`, {
        method: 'POST',
        headers: { ...headers, Prefer: 'return=minimal' },
        body: JSON.stringify(row),
      });
      if (!response.ok) {
        const detail = await response.text().catch(() => '');
        logger.warn?.(`[supabase] insert failed (HTTP ${response.status}): ${detail.slice(0, 200)}`);
        return { ok: false, status: response.status };
      }
      return { ok: true };
    } catch (error) {
      logger.warn?.(`[supabase] insert error: ${error.message}`);
      return { ok: false, error: error.message };
    }
  }

  async function ping() {
    if (!configured) return { configured: false, reachable: false };
    try {
      const response = await fetch(`${url}/rest/v1/${messagesTable}?select=id&limit=1`, { headers });
      return { configured: true, reachable: response.ok, status: response.status };
    } catch (error) {
      return { configured: true, reachable: false, error: error.message };
    }
  }

  return { configured, insertMessage, ping };
}
