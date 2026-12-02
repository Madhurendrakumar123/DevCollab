// Delivers emails queued by infrastructure/queue/email.queue.js.
// Development: prints the email (verification / reset / invite links) to the server console.
// Production: plug an SMTP or transactional provider (e.g. nodemailer) into `deliver`.
const { Worker } = require('bullmq');
const { getRedis } = require('../config/redis');
const logger = require('../config/logger');

async function deliver({ to, subject, text }) {
  console.log(`\n[email] to=${to}\n[email] subject="${subject}"\n[email] ${text}\n`);
}

function start() {
  const connection = getRedis();
  if (!connection) return null; // email.queue.js already logs the email itself when there is no queue
  const worker = new Worker('email', (job) => deliver(job.data), { connection });
  worker.on('failed', (job, err) => logger.error({ to: job?.data?.to, err: err.message }, 'email failed'));
  return worker;
}
module.exports = { start };
