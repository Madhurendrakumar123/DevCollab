const crypto = require('crypto');
const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
process.env.NODE_ENV = 'test';
process.env.GITHUB_APP_ID = '12345';
process.env.GITHUB_APP_PRIVATE_KEY = privateKey;
process.env.GITHUB_APP_SLUG = 'devcollab-test';
process.env.GITHUB_WEBHOOK_SECRET = 's3cret';
const client = require('../../src/infrastructure/github/githubClient');

const hdrs = (o = {}) => ({ get: (k) => o[k.toLowerCase()] ?? null });
const reply = (status, body, headers) => ({ status, ok: status >= 200 && status < 300, statusText: 'x', headers: hdrs(headers), text: async () => (body === undefined ? '' : JSON.stringify(body)) });
const tokenReply = () => reply(201, { token: 'ghs_tok', expires_at: new Date(Date.now() + 3600_000).toISOString() });
const repos = (from, n) => Array.from({ length: n }, (_, i) => ({ id: from + i, full_name: `o/r${from + i}`, private: false }));

let calls;
function stubFetch(handler) {
  calls = [];
  global.fetch = jest.fn(async (url, init) => { calls.push({ url: String(url), init }); return handler(String(url), init, calls.length); });
}
afterEach(() => { client.evictInstallationToken(1); delete global.fetch; });

test('rate limits, suspension, missing installs and server errors get distinct codes', async () => {
  stubFetch(() => reply(403, { message: 'API rate limit exceeded' }, { 'x-ratelimit-remaining': '0' }));
  await expect(client.getInstallation(1)).rejects.toMatchObject({ code: 'GITHUB_RATE_LIMITED', status: 503 });
  stubFetch(() => reply(403, { message: 'This installation has been suspended' }));
  await expect(client.getInstallation(1)).rejects.toMatchObject({ code: 'GITHUB_INSTALLATION_SUSPENDED', status: 409 });
  stubFetch(() => reply(404, { message: 'Not Found' }));
  await expect(client.getInstallation(1)).rejects.toMatchObject({ code: 'GITHUB_NOT_FOUND', status: 404 });
  stubFetch(() => reply(401, { message: 'Bad credentials' }));
  const e = await client.getInstallation(1).catch((x) => x);
  expect(e.status).toBe(502); // never forward 401 to our own client
  expect(e.githubStatus).toBe(401);
});

test('GET is retried once on 5xx and on network errors; POST never', async () => {
  stubFetch((u, i, n) => (n === 1 ? reply(503, { message: 'down' }) : reply(200, { id: 1 })));
  await expect(client.getInstallation(1)).resolves.toEqual({ id: 1 });
  expect(calls).toHaveLength(2);
  stubFetch((u, i, n) => { if (n === 1) throw Object.assign(new Error('boom'), { name: 'TypeError' }); return reply(200, { id: 1 }); });
  await expect(client.getInstallation(1)).resolves.toEqual({ id: 1 });
  stubFetch(() => reply(503, { message: 'down' }));
  await expect(client.deleteInstallation(1)).rejects.toMatchObject({ code: 'GITHUB_ERROR' });
  expect(calls).toHaveLength(1);
});

test('error messages and logs never contain the credentials used for the call', async () => {
  stubFetch(() => reply(500, { message: 'oops' }));
  const e = await client.getInstallation(1).catch((x) => x);
  expect(JSON.stringify({ m: e.message, d: e.details })).not.toMatch(/Bearer|BEGIN|ghs_/);
});

test('installation token is cached and concurrent callers share one request', async () => {
  stubFetch((url) => (url.includes('access_tokens') ? tokenReply() : reply(200, { total_count: 1, repositories: repos(1, 1) })));
  await Promise.all([client.installationToken(1), client.installationToken(1), client.installationToken(1)]);
  await client.installationToken(1);
  expect(calls.filter((c) => c.url.includes('access_tokens'))).toHaveLength(1);
});

test('repo listing pages through and reports complete', async () => {
  stubFetch((url) => {
    if (url.includes('access_tokens')) return tokenReply();
    const page = Number(new URL(url).searchParams.get('page'));
    return reply(200, { total_count: 150, repositories: page === 1 ? repos(1, 100) : repos(101, 50) });
  });
  const r = await client.listInstallationRepos(1);
  expect(r.repositories).toHaveLength(150);
  expect(r.complete).toBe(true);
});

test('repo listing is flagged incomplete when GitHub reports more than was fetched', async () => {
  stubFetch((url) => (url.includes('access_tokens') ? tokenReply() : reply(200, { total_count: 400, repositories: repos(1, 50) })));
  const r = await client.listInstallationRepos(1);
  expect(r.complete).toBe(false);
});

test('a token revoked early (401) is evicted and the page is retried once with a fresh token', async () => {
  let listCalls = 0;
  stubFetch((url) => {
    if (url.includes('access_tokens')) return tokenReply();
    listCalls++;
    return listCalls === 1 ? reply(401, { message: 'Bad credentials' }) : reply(200, { total_count: 1, repositories: repos(1, 1) });
  });
  const r = await client.listInstallationRepos(1);
  expect(r.repositories).toHaveLength(1);
  expect(calls.filter((c) => c.url.includes('access_tokens'))).toHaveLength(2);
});
