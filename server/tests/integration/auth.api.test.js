// End-to-end HTTP flow through the real Express app (routes, cookie-parser, validation, rate-limit wiring,
// error handler). Only the persistence layer and the email queue are replaced, so no Postgres/Redis needed.
process.env.NODE_ENV = 'test';
process.env.JWT_ACCESS_SECRET = 'integration-secret-integration-secret-1';
process.env.AUTH_REFRESH_REUSE_GRACE_SECONDS = '0'; // make token-reuse detection deterministic over HTTP

jest.mock('@prisma/client', () => ({ PrismaClient: class {} }));
jest.mock('../../src/modules/auth/auth.repository', () => require('../fixtures/inMemoryAuthRepo').createInMemoryAuthRepo());
jest.mock('../../src/modules/users/user.repository', () => {
  const auth = require('../../src/modules/auth/auth.repository');
  const pub = (u) => u && ({ id: u.id, email: u.email, name: u.name, avatarUrl: u.avatarUrl, emailVerified: u.emailVerified, createdAt: u.createdAt });
  return {
    findById: async (id) => pub(auth.__state.users.find((u) => u.id === id)) || null,
    update: async (id, data) => pub(await auth.updateUser(id, data)),
    organizations: async () => [],
  };
});
jest.mock('../../src/infrastructure/queue/email.queue', () => ({ sendEmail: jest.fn(async () => {}) }));

const request = require('supertest');
const app = require('../../src/app');
const repo = require('../../src/modules/auth/auth.repository');
const { sendEmail } = require('../../src/infrastructure/queue/email.queue');

const PW = 'Correct-Horse-9';
const creds = { email: 'ann@example.com', name: 'Ann', password: PW };
const cookieOf = (res) => (res.headers['set-cookie'] || []).find((c) => c.startsWith('refresh_token=')) || '';
const cookieValue = (res) => cookieOf(res).split(';')[0]; // "refresh_token=abc"
const lastToken = () => sendEmail.mock.calls.at(-1)[0].text.split('token=')[1];
const register = () => request(app).post('/api/auth/register').send(creds);

beforeEach(() => { repo.__reset(); sendEmail.mockClear(); });

test('register sets a hardened refresh cookie and never leaks secrets', async () => {
  const r = await register();
  expect(r.status).toBe(201);
  const c = cookieOf(r);
  expect(c).toMatch(/HttpOnly/i);
  expect(c).toMatch(/Path=\/api\/auth/);
  expect(c).toMatch(/SameSite=Lax/i);
  expect(r.body.accessToken).toBeTruthy();
  expect(r.body.refreshToken).toBeUndefined();
  expect(JSON.stringify(r.body)).not.toMatch(/passwordHash|\$2/);
  expect(r.headers['cache-control']).toMatch(/no-store/);
});

test('register/login validation and credential errors', async () => {
  expect((await request(app).post('/api/auth/register').send({ ...creds, password: 'password123' })).status).toBe(400);
  await register();
  expect((await register()).status).toBe(409);
  const bad = await request(app).post('/api/auth/login').send({ email: creds.email, password: 'wrong-wrong-1' });
  const ghost = await request(app).post('/api/auth/login').send({ email: 'ghost@example.com', password: PW });
  expect(bad.status).toBe(401);
  expect(ghost.body.error.message).toBe(bad.body.error.message);
});

test('protected profile routes use the token identity and whitelist fields', async () => {
  const r = await register();
  const auth = { Authorization: `Bearer ${r.body.accessToken}` };
  const me = await request(app).get('/api/users/me').set(auth);
  expect(me.status).toBe(200);
  expect(me.body).not.toHaveProperty('passwordHash');
  const upd = await request(app).patch('/api/users/me').set(auth).send({ name: 'Ann B', email: 'evil@example.com', emailVerified: true });
  expect(upd.status).toBe(200);
  expect(upd.body.name).toBe('Ann B');
  expect(upd.body.email).toBe('ann@example.com');
  expect(repo.__state.users[0].emailVerified).toBe(false);
  expect((await request(app).patch('/api/users/me').set(auth).send({ avatarUrl: 'javascript:alert(1)' })).status).toBe(400);
  expect((await request(app).get('/api/users/me')).status).toBe(401);
  expect((await request(app).get('/api/users/me').set('Authorization', 'Bearer garbage')).status).toBe(401);
});

test('refresh rotates the cookie; replaying the old one is rejected and revokes all sessions', async () => {
  const r1 = await register();
  const old = cookieValue(r1);
  const r2 = await request(app).post('/api/auth/refresh').set('Cookie', old).send({});
  expect(r2.status).toBe(200);
  expect(cookieValue(r2)).not.toBe(old);
  const replay = await request(app).post('/api/auth/refresh').set('Cookie', old).send({});
  expect(replay.status).toBe(401);
  const afterTheft = await request(app).post('/api/auth/refresh').set('Cookie', cookieValue(r2)).send({});
  expect(afterTheft.status).toBe(401);
  expect(cookieOf(afterTheft)).toMatch(/refresh_token=;/); // dead cookie is cleared
});

test('refresh without a cookie, and with a foreign Origin, is rejected', async () => {
  expect((await request(app).post('/api/auth/refresh').send({})).status).toBe(401);
  const r = await register();
  const csrf = await request(app).post('/api/auth/refresh').set('Cookie', cookieValue(r)).set('Origin', 'https://evil.example.net').send({});
  expect(csrf.status).toBe(403);
  const ok = await request(app).post('/api/auth/refresh').set('Cookie', cookieValue(r)).set('Origin', 'http://localhost:5173').send({});
  expect(ok.status).toBe(200);
});

test('logout invalidates the refresh token and clears the cookie', async () => {
  const r = await register();
  const out = await request(app).post('/api/auth/logout').set('Cookie', cookieValue(r)).send({});
  expect(out.status).toBe(204);
  expect(cookieOf(out)).toMatch(/refresh_token=;/);
  expect((await request(app).post('/api/auth/refresh').set('Cookie', cookieValue(r)).send({})).status).toBe(401);
});

test('email verification link works once', async () => {
  const r = await register();
  const token = lastToken();
  expect((await request(app).post('/api/auth/verify-email').send({ token })).status).toBe(200);
  expect(repo.__state.users[0].emailVerified).toBe(true);
  expect((await request(app).post('/api/auth/verify-email').send({ token })).status).toBe(400);
  expect((await request(app).post('/api/auth/verify-email').send({ token: 'short' })).status).toBe(400);
  expect((await request(app).post('/api/auth/resend-verification')).status).toBe(401);
  expect(r.status).toBe(201);
});

test('forgot/reset: generic response, single-use token, old sessions die, new password works', async () => {
  const r = await register();
  const unknown = await request(app).post('/api/auth/forgot-password').send({ email: 'ghost@example.com' });
  const known = await request(app).post('/api/auth/forgot-password').send({ email: creds.email });
  expect(unknown.status).toBe(200); expect(known.status).toBe(200);
  expect(unknown.body).toEqual(known.body);
  const token = lastToken();
  expect((await request(app).post('/api/auth/reset-password').send({ token, password: 'Brand-New-Pass-7' })).status).toBe(200);
  expect((await request(app).post('/api/auth/reset-password').send({ token, password: 'Another-Pass-88' })).status).toBe(400);
  expect((await request(app).post('/api/auth/refresh').set('Cookie', cookieValue(r)).send({})).status).toBe(401);
  expect((await request(app).post('/api/auth/login').send({ email: creds.email, password: PW })).status).toBe(401);
  expect((await request(app).post('/api/auth/login').send({ email: creds.email, password: 'Brand-New-Pass-7' })).status).toBe(200);
});

test('sessions: list, revoke another device, change password, logout-all', async () => {
  const a = await register();
  const b = await request(app).post('/api/auth/login').send({ email: creds.email, password: PW });
  const auth = { Authorization: `Bearer ${a.body.accessToken}` };
  expect((await request(app).get('/api/auth/sessions')).status).toBe(401);
  const list = await request(app).get('/api/auth/sessions').set(auth).set('Cookie', cookieValue(a));
  expect(list.body.sessions).toHaveLength(2);
  expect(list.body.sessions.filter((s) => s.current)).toHaveLength(1);
  const other = list.body.sessions.find((s) => !s.current);
  expect((await request(app).delete(`/api/auth/sessions/${other.id}`).set(auth).set('Cookie', cookieValue(a))).status).toBe(204);
  expect((await request(app).post('/api/auth/refresh').set('Cookie', cookieValue(b)).send({})).status).toBe(401);

  const wrong = await request(app).post('/api/auth/change-password').set(auth).set('Cookie', cookieValue(a)).send({ currentPassword: 'nope-nope-1', newPassword: 'Brand-New-Pass-7' });
  expect(wrong.status).toBe(400);
  const changed = await request(app).post('/api/auth/change-password').set(auth).set('Cookie', cookieValue(a)).send({ currentPassword: PW, newPassword: 'Brand-New-Pass-7' });
  expect(changed.status).toBe(200);
  expect(changed.body.keptCurrentSession).toBe(true);

  expect((await request(app).post('/api/auth/logout-all').set(auth).set('Cookie', cookieValue(a))).status).toBe(200);
  expect((await request(app).post('/api/auth/refresh').set('Cookie', cookieValue(a)).send({})).status).toBe(401);
});
