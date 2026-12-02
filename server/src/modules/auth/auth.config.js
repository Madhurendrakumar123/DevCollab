// Auth-specific settings. Shared secrets/TTLs still come from src/config/env.js;
// the optional knobs below are read here so the shared env schema stays untouched
// (they can be moved into env.js later without changing any caller).
const { z } = require('zod');
const env = require('../../config/env');

const bool = z.enum(['true', 'false']).transform((v) => v === 'true');
const schema = z.object({
  BCRYPT_ROUNDS: z.coerce.number().int().min(4).max(15).optional(),
  AUTH_COOKIE_SAMESITE: z.enum(['lax', 'strict', 'none']).default('lax'),
  AUTH_COOKIE_DOMAIN: z.string().trim().min(1).optional(),
  // Browsers get the refresh token ONLY as an httpOnly cookie. Enable this solely for non-browser clients.
  AUTH_REFRESH_TOKEN_IN_BODY: bool.default('false'),
  // A just-rotated token presented again inside this window is treated as a benign race (two tabs), not theft.
  AUTH_REFRESH_REUSE_GRACE_SECONDS: z.coerce.number().int().min(0).max(120).default(10),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  throw new Error(`Invalid auth environment: ${JSON.stringify(parsed.error.flatten().fieldErrors)}`);
}
const o = parsed.data;
const isProd = env.NODE_ENV === 'production';

if (isProd && (env.JWT_ACCESS_SECRET.length < 32 || /change-me|dev-only/i.test(env.JWT_ACCESS_SECRET))) {
  throw new Error('JWT_ACCESS_SECRET must be a unique random value of at least 32 characters in production');
}

const clientUrls = env.CLIENT_URL.split(',').map((s) => s.trim()).filter(Boolean);
const toOrigin = (u) => { try { return new URL(u).origin; } catch { return u.replace(/\/+$/, ''); } };

module.exports = {
  isProd,
  jwtAccessSecret: env.JWT_ACCESS_SECRET,
  jwtAccessTtl: env.JWT_ACCESS_TTL,
  refreshTtlDays: env.REFRESH_TOKEN_TTL_DAYS,
  // Cheap rounds under test keep the suite fast; production default is 12.
  bcryptRounds: o.BCRYPT_ROUNDS ?? (env.NODE_ENV === 'test' ? 4 : 12),
  cookieSameSite: o.AUTH_COOKIE_SAMESITE,
  cookieDomain: o.AUTH_COOKIE_DOMAIN,
  // SameSite=None is only accepted by browsers together with Secure.
  cookieSecure: isProd || o.AUTH_COOKIE_SAMESITE === 'none',
  refreshInBody: o.AUTH_REFRESH_TOKEN_IN_BODY,
  reuseGraceMs: o.AUTH_REFRESH_REUSE_GRACE_SECONDS * 1000,
  // CLIENT_URL may hold a comma-separated allow-list (it does for CORS); links use the first entry.
  primaryClientUrl: (clientUrls[0] || 'http://localhost:5173').replace(/\/+$/, ''),
  clientOrigins: clientUrls.map(toOrigin),
};
