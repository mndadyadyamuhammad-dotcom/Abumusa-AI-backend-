/**
 * CORS configuration.
 *
 * CORS_ORIGINS unset or "*"  -> every origin is allowed (default, easiest for a
 *                              frontend loaded from a WebView / file:// / any host).
 * CORS_ORIGINS="a,b"        -> only those exact origins are allowed.
 *
 * Requests without an Origin header (curl, server-to-server, some Android
 * WebViews) are always allowed - CORS only exists to gate browsers.
 */
export function corsOptions(config) {
  const allowed = config.cors.origins;

  // Wildcard mode sends a literal "*" header (not an echoed origin).
  // Allow-list mode echoes the origin only when it is listed.
  const originOption =
    allowed === '*'
      ? '*'
      : function originCheck(origin, callback) {
          if (!origin) return callback(null, true);
          if (allowed.includes(origin)) return callback(null, true);
          // Not allowed: omit the CORS header instead of throwing a 500.
          return callback(null, false);
        };

  return {
    origin: originOption,
    methods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-API-Key'],
    exposedHeaders: ['Content-Type'],
    credentials: false,
    maxAge: 86400,
    optionsSuccessStatus: 204,
  };
}
