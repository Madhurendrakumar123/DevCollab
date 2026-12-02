// GitHub App client: app-level JWT auth (RS256), short-lived installation tokens, and the few REST calls we need.
// Uses the global fetch of Node 20+, so there is no extra dependency.
const jwt = require('jsonwebtoken');
const env = require('../../config/env');
const AppError = require('../../shared/errors/AppError');

const API = 'https://api.github.com';

// Accepts a PEM, a PEM with literal "\n" sequences (typical in .env / Docker), or a base64-encoded PEM.
function normalizePrivateKey(raw) {
  if (!raw) return null;
  let key = raw.trim();
  if (!key.startsWith('-----BEGIN')) {
    try { key = Buffer.from(key, 'base64').toString('utf8'); } catch { /* fall through */ }
  }
  return key.replace(/\\n/g, '\n');
}

const isConfigured = () => Boolean(env.GITHUB_APP_ID && env.GITHUB_APP_PRIVATE_KEY && env.GITHUB_APP_SLUG && env.GITHUB_WEBHOOK_SECRET);
const isOAuthConfigured = () => Boolean(env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET);

// The App authenticates AS ITSELF with a JWT valid for <10 minutes (GitHub's maximum).
function appJwt(now = Math.floor(Date.now() / 1000)) {
  const key = normalizePrivateKey(env.GITHUB_APP_PRIVATE_KEY);
  if (!env.GITHUB_APP_ID || !key) throw AppError.badRequest('GitHub App is not configured on the server');
  return jwt.sign({ iat: now - 60, exp: now + 9 * 60, iss: env.GITHUB_APP_ID }, key, { algorithm: 'RS256' });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const RETRY_DELAY_MS = 250;

// Turns a failed GitHub response into an AppError the rest of the app can reason about. Messages are kept short and
// never include request headers/bodies, so credentials cannot leak into logs or API responses.
// Never forward GitHub's 401/403 as-is: our own client treats 401 as "access token expired" and would loop.
function toAppError(res, data) {
  const msg = String(data?.message || res.statusText || 'request failed').slice(0, 200);
  const rateLimited = res.status === 429
    || (res.status === 403 && (res.headers?.get?.('x-ratelimit-remaining') === '0' || res.headers?.get?.('retry-after') || /rate limit/i.test(msg)));
  let err;
  if (rateLimited) {
    err = new AppError(503, 'GitHub rate limit reached, try again shortly', 'GITHUB_RATE_LIMITED');
    err.retryAfter = Number(res.headers?.get?.('retry-after')) || undefined;
  } else if (res.status === 403 && /suspended/i.test(msg)) {
    err = new AppError(409, 'The GitHub installation is suspended', 'GITHUB_INSTALLATION_SUSPENDED');
  } else if (res.status === 404) {
    err = new AppError(404, `GitHub: ${msg}`, 'GITHUB_NOT_FOUND');
  } else {
    err = new AppError(502, `GitHub: ${msg}`, 'GITHUB_ERROR');
  }
  err.githubStatus = res.status; // for server-side decisions only; AppError.status is what clients see
  return err;
}

// GETs are retried once on network errors and 5xx; writes are never retried (they are not idempotent).
async function request(path, { token, method = 'GET', body, query, headers = {}, retries = method === 'GET' ? 1 : 0 } = {}) {
  const url = new URL(path.startsWith('http') ? path : API + path);
  for (const [k, v] of Object.entries(query || {})) url.searchParams.set(k, String(v));
  for (let attempt = 0; ; attempt++) {
    let res;
    try {
      res = await fetch(url, {
        method,
        headers: {
          Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'DevCollab',
          ...(token && { Authorization: `Bearer ${token}` }), ...(body && { 'Content-Type': 'application/json' }), ...headers,
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(10_000),
      });
    } catch (e) {
      if (attempt < retries) { await sleep(RETRY_DELAY_MS); continue; }
      throw new AppError(502, `Could not reach GitHub (${e.name})`, 'GITHUB_UNREACHABLE');
    }
    if (res.status >= 500 && attempt < retries) { await sleep(RETRY_DELAY_MS); continue; }
    if (res.status === 204) return null;
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { /* non-JSON body */ }
    if (!res.ok) throw toAppError(res, data);
    return data;
  }
}

// Installation tokens last 1h; cache per installation and refresh when <5 minutes remain.
// Concurrent callers share one in-flight request instead of minting a token each.
const tokenCache = new Map();
const tokenInFlight = new Map();
async function installationToken(installationId) {
  const id = String(installationId);
  const hit = tokenCache.get(id);
  if (hit && hit.expiresAt - Date.now() > 5 * 60_000) return hit.token;
  if (tokenInFlight.has(id)) return tokenInFlight.get(id);
  const p = request(`/app/installations/${id}/access_tokens`, { method: 'POST', token: appJwt() })
    .then((data) => { tokenCache.set(id, { token: data.token, expiresAt: Date.parse(data.expires_at) }); return data.token; })
    .finally(() => tokenInFlight.delete(id));
  tokenInFlight.set(id, p);
  return p;
}
// Drop a cached token (revoked early, installation removed or disconnected).
const evictInstallationToken = (installationId) => { tokenCache.delete(String(installationId)); };

const getInstallation = (installationId) => request(`/app/installations/${installationId}`, { token: appJwt() });
const deleteInstallation = (installationId) => request(`/app/installations/${installationId}`, { method: 'DELETE', token: appJwt() });

const MAX_REPO_PAGES = 50; // 5000 repositories

// Returns { repositories, complete }. `complete` is false when the listing hit the page cap or GitHub reports more
// repositories than were fetched: callers MUST NOT treat a partial listing as the full set (it would delete real repos).
async function listInstallationRepos(installationId) {
  const fetchPage = async (page, retried = false) => {
    const token = await installationToken(installationId);
    try {
      return await request('/installation/repositories', { token, query: { per_page: 100, page } });
    } catch (e) {
      if (e.githubStatus === 401 && !retried) { evictInstallationToken(installationId); return fetchPage(page, true); } // revoked before expiry
      throw e;
    }
  };
  const repositories = [];
  let total = null;
  let complete = false;
  for (let page = 1; page <= MAX_REPO_PAGES; page++) {
    const data = await fetchPage(page);
    const batch = Array.isArray(data?.repositories) ? data.repositories : [];
    if (typeof data?.total_count === 'number') total = data.total_count;
    repositories.push(...batch);
    if (batch.length < 100) { complete = true; break; }
  }
  if (complete && total !== null && repositories.length < total) complete = false;
  return { repositories, complete };
}

// --- OAuth (user-to-server): proves WHICH GitHub user completed the install ---
async function exchangeOAuthCode(code) {
  const data = await request('https://github.com/login/oauth/access_token', {
    method: 'POST', body: { client_id: env.GITHUB_CLIENT_ID, client_secret: env.GITHUB_CLIENT_SECRET, code },
  });
  if (!data?.access_token) throw AppError.badRequest(`GitHub OAuth failed: ${data?.error_description || data?.error || 'no token'}`);
  return data.access_token;
}

async function listUserInstallationIds(userToken) {
  const ids = [];
  for (let page = 1; page <= 10; page++) {
    const data = await request('/user/installations', { token: userToken, query: { per_page: 100, page } });
    ids.push(...data.installations.map((i) => String(i.id)));
    if (data.installations.length < 100) break;
  }
  return ids;
}

module.exports = {
  isConfigured, isOAuthConfigured, appJwt, normalizePrivateKey, installationToken,
  evictInstallationToken, getInstallation, deleteInstallation, listInstallationRepos, exchangeOAuthCode, listUserInstallationIds,
};
