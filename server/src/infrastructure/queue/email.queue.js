const { getQueue } = require('./queue');
const logger = require('../../config/logger');
// Enqueue an email; without Redis, log it (dev convenience: tokens appear in logs).
async function sendEmail(job) {
  const q = getQueue('email');
  if (q) return q.add('send', job, { attempts: 3, backoff: { type: 'exponential', delay: 2000 } });
  console.log(`[email:dev] to=${job.to} subject="${job.subject}"\n${job.text}`);
  logger.info({ to: job.to }, 'email (no queue)');
}
module.exports = { sendEmail };
