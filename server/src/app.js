const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const rateLimit = require('express-rate-limit');
const pinoHttp = require('pino-http');

const env = require('./config/env');
const logger = require('./config/logger');
const corsOptions = require('./config/cors');
const errorHandler = require('./middleware/errorHandler');
const notFound = require('./middleware/notFound');

BigInt.prototype.toJSON = function () { return this.toString(); };

const app = express();
app.set('trust proxy', env.TRUST_PROXY);
app.use(helmet(env.NODE_ENV === 'production' ? undefined : { contentSecurityPolicy: false }));
app.use(cors(corsOptions));
app.use(pinoHttp({ logger })); // request logging + x-request-id

// Health probes: cheap, before the limiter
app.get('/health', (_req, res) => res.json({ status: 'ok', uptime: process.uptime() }));

// Webhook: raw body BEFORE express.json()
app.post('/api/github/webhooks', express.raw({ type: 'application/json', limit: '5mb' }), require('./modules/github/webhook.controller'));

app.use(express.json({ limit: '1mb' }));
app.use(cookieParser(env.COOKIE_SECRET));

app.use('/api', rateLimit({ windowMs: 60_000, max: 100, standardHeaders: 'draft-7', legacyHeaders: false })); // one line
app.use('/api', require('./routes'));

app.use(notFound);
app.use(errorHandler);
module.exports = app;