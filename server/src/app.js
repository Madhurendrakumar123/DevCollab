require('dotenv').config();
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const corsOptions = require('./config/cors');
const errorHandler = require('./middleware/errorHandler');
const notFound = require('./middleware/notFound');

// BigInt (GitHub ids) is not JSON-serialisable by default.
BigInt.prototype.toJSON = function () { return this.toString(); };

const app = express();
app.set('trust proxy', Number(process.env.TRUST_PROXY) || false);
app.use(helmet());
app.use(cors(corsOptions));

// GitHub webhooks need the raw body for signature verification, so mount before express.json().
app.post('/api/github/webhooks', express.raw({ type: 'application/json', limit: '5mb' }), require('./modules/github/webhook.controller'));

app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());
app.use('/api', require('./routes'));
app.use(notFound);
app.use(errorHandler);
module.exports = app;
