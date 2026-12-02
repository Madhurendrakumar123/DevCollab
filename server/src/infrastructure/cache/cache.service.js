const { getRedis } = require('../../config/redis');
module.exports = {
  async get(key) { const r = getRedis(); if (!r) return null; const v = await r.get(key); return v ? JSON.parse(v) : null; },
  async set(key, value, ttlSec = 60) { const r = getRedis(); if (r) await r.set(key, JSON.stringify(value), 'EX', ttlSec); },
  async del(key) { const r = getRedis(); if (r) await r.del(key); },
};
