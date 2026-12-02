const env = require('../../config/env');
const { verifySignature } = require('../../infrastructure/github/webhookSignature');
const service = require('./webhook.service');
const { parseHeaders } = require('./webhook.validation');
const asyncHandler = require('../../shared/utils/asyncHandler');
const AppError = require('../../shared/errors/AppError');
const logger = require('../../config/logger');

// Mounted with express.raw() so the signature is verified over the exact bytes GitHub sent.
module.exports = asyncHandler(async (req, res) => {
  if (!env.GITHUB_WEBHOOK_SECRET) logger.warn('GITHUB_WEBHOOK_SECRET is not set: every webhook is rejected');
  // 1. Authenticate before looking at anything else (same 401 whether the secret is missing, wrong or the body is not raw).
  if (!verifySignature(req.body, req.headers['x-hub-signature-256'], env.GITHUB_WEBHOOK_SECRET)) throw AppError.unauthorized('Invalid signature');

  // 2. Only now trust the headers and the body.
  const headers = parseHeaders(req.headers);
  if (!headers) throw AppError.badRequest('Missing or invalid X-GitHub-Event / X-GitHub-Delivery header');
  let payload;
  try { payload = JSON.parse(req.body.toString('utf8')); } catch { throw AppError.badRequest('Invalid JSON'); }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw AppError.badRequest('Payload must be a JSON object');

  const { statusCode, body } = await service.handle({ ...headers, payload, rawBody: req.body });
  res.status(statusCode).json(body);
});
