const { Queue } = require('bullmq');
const { getRedis } = require('../../config/redis');
const queues = {};
// Returns null when Redis isn't configured so callers can fall back to inline handling.
function getQueue(name) {
  const connection = getRedis();
  if (!connection) return null;
  if (!queues[name]) queues[name] = new Queue(name, { connection });
  return queues[name];
}
module.exports = { getQueue };
