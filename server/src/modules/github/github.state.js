// Signed, single-use state for the GitHub App installation redirect.
// - Signed (HS256) with a secret derived from JWT_ACCESS_SECRET, so it can never be replayed as an access token.
// - Bound to the organization AND the user who started the flow.
// - Expires after 10 minutes and carries a random `jti`, which consumeState() accepts exactly once
//   (Redis SET NX; Redis is required, there is no in-memory fallback).
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const env = require('../../config/env');
const AppError = require('../../shared/errors/AppError');
const { getRedis } = require('../../config/redis');

const AUDIENCE = 'github-install';
const TTL_SECONDS = 10 * 60;
const REDIS_TIMEOUT_MS = 2_000; // ioredis is configured to retry forever; never let the callback hang on it

const stateSecret = () => `${env.JWT_ACCESS_SECRET}:github-install-state`;

function signState({ orgId, userId }) {
  return jwt.sign({ orgId, userId }, stateSecret(), {
    expiresIn: TTL_SECONDS, audience: AUDIENCE, algorithm: 'HS256', jwtid: crypto.randomUUID(),
  });
}

// Throws on a bad signature, wrong audience, expiry or a malformed payload.
function verifyState(token) {
  const payload = jwt.verify(token, stateSecret(), { audience: AUDIENCE, algorithms: ['HS256'] });
  if (typeof payload.orgId !== 'string' || typeof payload.userId !== 'string' || typeof payload.jti !== 'string') {
    throw new Error('Malformed GitHub install state');
  }
  return payload;
}

// Resolves true the first time a state is presented and false for every replay (atomic SET NX in Redis).
// Fails closed: if Redis is not configured, unreachable or too slow, this throws and the callback is rejected.
// There is deliberately no in-memory fallback: with several server instances it would accept a replay on another one.
async function consumeState(payload) {
  const redis = getRedis();
  if (!redis) throw new AppError(503, 'GitHub install state store (Redis) is not configured', 'GITHUB_STATE_STORE_UNAVAILABLE');
  let timer;
  const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Redis timeout')), REDIS_TIMEOUT_MS); });
  try {
    const res = await Promise.race([redis.set(`github:install-state:${payload.jti}`, '1', 'EX', TTL_SECONDS + 60, 'NX'), timeout]);
    return res === 'OK';
  } catch {
    throw new AppError(503, 'GitHub install state store (Redis) is unavailable', 'GITHUB_STATE_STORE_UNAVAILABLE');
  } finally {
    clearTimeout(timer);
  }
}

module.exports = { signState, verifyState, consumeState, TTL_SECONDS, REDIS_TIMEOUT_MS };
