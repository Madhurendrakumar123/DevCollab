const rateLimit = require('express-rate-limit');
const env = require('../config/env');
const make = (windowMs, max) =>
  rateLimit({
    windowMs, max, standardHeaders: true, legacyHeaders: false,
    skip: () => env.NODE_ENV === 'test',
    message: { error: { code: 'RATE_LIMITED', message: 'Too many requests' } },
  });
module.exports = { apiLimiter: make(60_000, 300), authLimiter: make(15 * 60_000, 30) };
