process.env.NODE_ENV = 'test';
jest.mock('@prisma/client', () => ({ PrismaClient: class {} })); // DB-free, same approach as api.test.js
const request = require('supertest');
const app = require('../../src/app');

// Auth gate: every notification and comment route must reject anonymous callers before touching any data.
test.each([
  ['get', '/api/notifications'],
  ['get', '/api/notifications/unread-count'],
  ['get', '/api/notifications/preferences'],
  ['put', '/api/notifications/preferences'],
  ['post', '/api/notifications/read-all'],
  ['post', '/api/notifications/abc/read'],
  ['post', '/api/notifications/abc/unread'],
  ['delete', '/api/notifications/abc'],
  ['get', '/api/organizations/o1/issues/i1/comments'],
  ['post', '/api/organizations/o1/issues/i1/comments'],
  ['patch', '/api/organizations/o1/issues/i1/comments/c1'],
  ['delete', '/api/organizations/o1/issues/i1/comments/c1'],
])('%s %s requires a token', async (method, url) => {
  expect((await request(app)[method](url)).status).toBe(401);
});
