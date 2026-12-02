const rateLimit = require('express-rate-limit');
const env = require('../../config/env');

// Auth-specific limiters, built like src/middleware/rateLimiter.js (which stays untouched).
// In-memory store: counters are per server instance. Use a shared store (e.g. rate-limit-redis) when scaling out.
const make = (windowMs, max, extra = {}) => rateLimit({
  windowMs, max, standardHeaders: true, legacyHeaders: false,
  skip: () => env.NODE_ENV === 'test',
  message: { error: { code: 'RATE_LIMITED', message: 'Too many requests, please try again later' } },
  ...extra,
});
const emailKey = (req) => String(req.body?.email ?? '').trim().toLowerCase().slice(0, 254);
const MIN = 60_000;

module.exports = {
  global: make(15 * MIN, 300),
  register: make(60 * MIN, 10),
  // Only failed attempts count; the per-account key slows credential stuffing against one email across many IPs' shared NAT.
  loginIp: make(15 * MIN, 50, { skipSuccessfulRequests: true }),
  loginAccount: make(15 * MIN, 10, { skipSuccessfulRequests: true, keyGenerator: (req) => `${req.ip}|${emailKey(req)}` }),
  refresh: make(15 * MIN, 60),
  verifyEmail: make(15 * MIN, 20),
  forgotIp: make(60 * MIN, 10),
  forgotAccount: make(60 * MIN, 3, { keyGenerator: (req) => emailKey(req) || req.ip }),
  reset: make(60 * MIN, 10),
  // Per-user limiters: mounted after `authenticate`, so req.user.id is trusted.
  resend: make(60 * MIN, 3, { keyGenerator: (req) => req.user.id }),
  changePassword: make(15 * MIN, 5, { keyGenerator: (req) => req.user.id }),
};
