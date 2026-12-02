const Redis = require('ioredis');
const env = require('./env');
const logger = require('./logger');

let client = null;
// Redis is optional in dev: without REDIS_URL, cache and queues degrade gracefully.
function getRedis() {
  if (!env.REDIS_URL) return null;
  if (!client) {
    client = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null, lazyConnect: false });
    client.on('error', (e) => logger.warn({ err: e.message }, 'redis error'));
  }
  return client;
}
module.exports = { getRedis };
