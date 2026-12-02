process.env.NODE_ENV = 'test';
jest.mock('@prisma/client', () => ({ PrismaClient: class {} })); // engine binaries unavailable offline; these tests never hit the DB
const request = require('supertest');
const app = require('../../src/app');

// DB-free checks: routing, auth gate, validation, webhook signature gate.
test('GET /api/health', async () => {
  const r = await request(app).get('/api/health');
  expect(r.status).toBe(200);
  expect(r.body.status).toBe('ok');
});
test('protected routes require a token', async () => {
  expect((await request(app).get('/api/users/me')).status).toBe(401);
  expect((await request(app).get('/api/organizations/x/projects')).status).toBe(401);
});
test('register validates input', async () => {
  const r = await request(app).post('/api/auth/register').send({ email: 'nope', password: 'short' });
  expect(r.status).toBe(400);
  expect(r.body.error.code).toBe('BAD_REQUEST');
});
test('github webhook rejects bad signature', async () => {
  const r = await request(app).post('/api/github/webhooks').set('Content-Type', 'application/json').send('{}');
  expect(r.status).toBe(401);
});
test('unknown route -> 404 JSON; unknown /api path -> 401 when unauthenticated', async () => {
  expect((await request(app).get('/nope')).status).toBe(404);
  expect((await request(app).get('/api/nope')).status).toBe(401);
});
