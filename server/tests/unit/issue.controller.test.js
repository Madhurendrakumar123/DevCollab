const mockService = { list: jest.fn(), get: jest.fn(), create: jest.fn(), update: jest.fn(), remove: jest.fn() };
jest.mock('../../src/modules/issues/issue.service', () => mockService);
const c = require('../../src/modules/issues/issue.controller');

const res = () => { const r = { status: jest.fn(() => r), json: jest.fn(() => r), end: jest.fn(() => r) }; return r; };
const run = (handler, req) => new Promise((resolve) => { const r = res(); handler(req, r, (err) => resolve({ err, r })); setImmediate(() => resolve({ r })); });
const base = (role, extra = {}) => ({ org: { id: 'o1' }, project: { id: 'p1' }, user: { id: 'u1' }, membership: { role }, params: { issueId: 'i1' }, body: { title: 'x' }, query: {}, ...extra });

beforeEach(() => Object.values(mockService).forEach((f) => f.mockReset()));

test('viewer cannot create or update (403) and the service is not called', async () => {
  expect((await run(c.create, base('VIEWER'))).err.status).toBe(403);
  expect((await run(c.update, base('VIEWER'))).err.status).toBe(403);
  expect(mockService.create).toHaveBeenCalledTimes(0);
  expect(mockService.update).toHaveBeenCalledTimes(0);
});
test('member create returns 201 with the service result, scoped to req.org and req.project', async () => {
  mockService.create.mockResolvedValue({ id: 'i1', key: 'DEV-1' });
  const { r } = await run(c.create, base('MEMBER'));
  expect(r.status).toHaveBeenCalledWith(201);
  expect(mockService.create).toHaveBeenCalledWith({ id: 'o1' }, { id: 'p1' }, 'u1', { title: 'x' });
});
test('update passes org, user and issue id from the authenticated context', async () => {
  mockService.update.mockResolvedValue({ id: 'i1' });
  await run(c.update, base('MEMBER', { body: { status: 'DONE' } }));
  expect(mockService.update).toHaveBeenCalledWith({ id: 'o1' }, 'u1', 'i1', { status: 'DONE' });
});
test('delete hands the caller role to the service and answers 204', async () => {
  mockService.remove.mockResolvedValue(undefined);
  const { r } = await run(c.remove, base('ADMIN'));
  expect(mockService.remove).toHaveBeenCalledWith({ id: 'o1' }, { id: 'u1', role: 'ADMIN' }, 'i1');
  expect(r.status).toHaveBeenCalledWith(204);
});
test('project-scoped list always passes the route project; org list passes none; response has paging', async () => {
  mockService.list.mockResolvedValue({ items: [], total: 0 });
  const { r } = await run(c.listForProject, base('VIEWER', { query: { page: 2, limit: 10 } }));
  expect(mockService.list.mock.calls[0][3]).toBe('p1');
  expect(r.json).toHaveBeenCalledWith({ items: [], total: 0, page: 2, limit: 10 });
  mockService.list.mockClear();
  await run(c.list, base('VIEWER'));
  expect(mockService.list.mock.calls[0][3]).toBeUndefined();
});
