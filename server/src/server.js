const http = require('http');
const env = require('./config/env');
const logger = require('./config/logger');
const app = require('./app');
const prisma = require('./infrastructure/database/prisma');
const { initSocket } = require('./infrastructure/sockets/socket');
const { startWorkers } = require('./jobs');

const server = http.createServer(app);
initSocket(server);
const workers = startWorkers();
server.listen(env.PORT, () => logger.info(`DevCollab API listening on :${env.PORT}`));

const shutdown = async () => {
  const timeout = setTimeout(() => {
    logger.error('Shutdown timed out, forcing exit');
    process.exit(1);
  }, 15_000).unref();

  try {
    await new Promise((resolve) => server.close(resolve));
    await Promise.all(workers.map((w) => w.close()));
  } catch (err) {
    logger.error({ err }, 'Graceful shutdown failed');
    process.exitCode = 1;
  } finally {
    try {
      await prisma.$disconnect();
    } finally {
      clearTimeout(timeout);
    }
  }
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
