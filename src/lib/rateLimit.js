/** Minimal in-memory, per-IP rate limiter (no external dependency). */
export function createRateLimiter({ windowMs = 60_000, max = 60 } = {}) {
  /** @type {Map<string, { count: number, resetAt: number }>} */
  const hits = new Map();

  return function rateLimiter(req, res, next) {
    const key = req.ip || req.socket?.remoteAddress || 'unknown';
    const now = Date.now();
    const entry = hits.get(key);

    if (!entry || now >= entry.resetAt) {
      hits.set(key, { count: 1, resetAt: now + windowMs });
    } else {
      entry.count += 1;
      if (entry.count > max) {
        const retryAfter = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
        res.set('Retry-After', String(retryAfter));
        res.status(429).json({
          ok: false,
          error: {
            code: 'RATE_LIMITED',
            message: `Too many requests. Please retry in ${retryAfter} second(s).`,
          },
        });
        return;
      }
    }

    if (hits.size > 5000) {
      for (const [ip, value] of hits) {
        if (now >= value.resetAt) hits.delete(ip);
      }
    }

    next();
  };
}
