const crypto = require('crypto');
const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
process.env.GITHUB_APP_ID = '12345';
process.env.GITHUB_APP_PRIVATE_KEY = privateKey.replace(/\n/g, '\\n'); // how it usually appears in .env
process.env.GITHUB_APP_SLUG = 'devcollab-test';
process.env.GITHUB_WEBHOOK_SECRET = 's3cret';

const jwt = require('jsonwebtoken');
const client = require('../../src/infrastructure/github/githubClient');
const app = require('../../src/modules/github/githubApp.service');

test('app JWT is RS256, issued by the app id and lives under 10 minutes', () => {
  const decoded = jwt.verify(client.appJwt(), publicKey, { algorithms: ['RS256'] });
  expect(decoded.iss).toBe('12345');
  expect(decoded.exp - decoded.iat).toBeLessThanOrEqual(600);
});

test('private key can be given as escaped-newline PEM or base64', () => {
  expect(client.normalizePrivateKey(privateKey.replace(/\n/g, '\\n'))).toBe(privateKey);
  expect(client.normalizePrivateKey(Buffer.from(privateKey).toString('base64'))).toBe(privateKey);
});

test('isConfigured needs id, key, slug and webhook secret', () => {
  expect(client.isConfigured()).toBe(true);
});

test('install state is bound to org+user, expires, and cannot be forged or reused as an access token', () => {
  const state = app.signState({ orgId: 'o1', userId: 'u1' });
  expect(app.verifyState(state)).toMatchObject({ orgId: 'o1', userId: 'u1' });
  expect(() => app.verifyState(state + 'x')).toThrow();
  const accessLike = jwt.sign({ orgId: 'o1', userId: 'u1' }, 'dev-only-access-secret-change-me', { audience: 'github-install' });
  expect(() => app.verifyState(accessLike)).toThrow();
  expect(app.installUrl({ orgId: 'o1', userId: 'u1' })).toContain('github.com/apps/devcollab-test/installations/new?state=');
});
