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

const shutdown = async () => { server.close(); await Promise.all(workers.map((w) => w.close())); await prisma.$disconnect(); process.exit(0); };
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
