process.env.NODE_ENV = 'test';
// DB-free: the Prisma wrapper is mocked, everything else (routers, validation, authorizeOrganization,
// authorizeProject, services, policies, errorHandler) is real. Auth is faked by setting req.user.
const mockPrisma = {
  membership: { findUnique: jest.fn(), findFirst: jest.fn() },
  project: { findFirst: jest.fn(), findMany: jest.fn(), count: jest.fn(), create: jest.fn(), update: jest.fn(), delete: jest.fn() },
  issue: { groupBy: jest.fn() },
  projectMember: { findMany: jest.fn(), create: jest.fn(), deleteMany: jest.fn() },
  label: { findMany: jest.fn(), count: jest.fn(), findFirst: jest.fn(), create: jest.fn(), update: jest.fn(), deleteMany: jest.fn() },
  activity: { create: jest.fn() },
};
jest.mock('../../src/infrastructure/database/prisma', () => mockPrisma);
// The issues module is another part's; a stub is enough to test the read-only-when-archived gate in front of it.
jest.mock('../../src/modules/issues/issue.routes', () => {
  const r = require('express').Router({ mergeParams: true });
  r.get('/', (req, res) => res.json({ items: [], total: 0 }));
  r.post('/', (req, res) => res.status(201).json({ created: true }));
  return { projectRouter: r };
});
const express = require('express');
const request = require('supertest');
const errorHandler = require('../../src/middleware/errorHandler');

const app = express();
app.use(express.json());
app.use((req, res, next) => { req.user = { id: 'u1', email: 'u1@test.dev' }; next(); });
app.use('/api/organizations/:orgId/projects', require('../../src/modules/projects/project.routes'));
app.use('/api/organizations/:orgId/labels', require('../../src/modules/labels/label.routes'));
app.use(errorHandler);

const P = '/api/organizations/org1/projects';
const L = '/api/organizations/org1/labels';
const project = { id: 'p1', organizationId: 'org1', name: 'Platform', key: 'DEV', status: 'ACTIVE', _count: { issues: 0, members: 0 } };
const archivedProject = { ...project, status: 'ARCHIVED' };
const as = (role) => mockPrisma.membership.findUnique.mockResolvedValue({ id: 'ms1', userId: 'u1', organizationId: 'org1', role, organization: { id: 'org1', name: 'Acme' } });
const activityActions = () => mockPrisma.activity.create.mock.calls.map(([a]) => a.data.action);

beforeEach(() => {
  const reset = (o) => Object.values(o).forEach((v) => (typeof v === 'function' ? v.mockReset() : reset(v)));
  reset(mockPrisma);
  mockPrisma.activity.create.mockResolvedValue({});
  mockPrisma.issue.groupBy.mockResolvedValue([]);
  mockPrisma.project.findFirst.mockResolvedValue(project);
});

describe('tenant boundary', () => {
  test('non-members get 404 on every project and label route (no org probing)', async () => {
    mockPrisma.membership.findUnique.mockResolvedValue(null);
    for (const [m, url] of [['get', P], ['post', P], ['get', `${P}/p1`], ['patch', `${P}/p1`], ['delete', `${P}/p1`], ['post', `${P}/p1/archive`],
      ['get', `${P}/p1/members`], ['post', `${P}/p1/members`], ['get', L], ['post', L], ['patch', `${L}/l1`], ['delete', `${L}/l1`]]) {
      const r = await request(app)[m](url).send({});
      expect([m, url, r.status]).toEqual([m, url, 404]);
    }
    expect(mockPrisma.membership.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { userId_organizationId: { userId: 'u1', organizationId: 'org1' } } }));
    expect(mockPrisma.project.create).not.toHaveBeenCalled();
    expect(mockPrisma.label.create).not.toHaveBeenCalled();
  });

  test('a project id from another org is a 404 (lookup is scoped to the URL org)', async () => {
    as('OWNER'); mockPrisma.project.findFirst.mockResolvedValue(null);
    for (const [m, url] of [['get', `${P}/foreign`], ['patch', `${P}/foreign`], ['delete', `${P}/foreign`], ['post', `${P}/foreign/archive`], ['get', `${P}/foreign/members`], ['get', `${P}/foreign/issues`]]) {
      const r = await request(app)[m](url).send({ name: 'Hijack' });
      expect([m, url, r.status]).toEqual([m, url, 404]);
    }
    expect(mockPrisma.project.findFirst).toHaveBeenCalledWith({ where: { id: 'foreign', organizationId: 'org1' } });
    expect(mockPrisma.project.update).not.toHaveBeenCalled();
    expect(mockPrisma.project.delete).not.toHaveBeenCalled();
  });
});

describe('GET /projects', () => {
  test('VIEWER gets the legacy bare array', async () => {
    as('VIEWER');
    mockPrisma.project.findMany.mockResolvedValue([{ ...project, _count: { issues: 2, members: 1 } }]);
    mockPrisma.issue.groupBy.mockResolvedValue([{ projectId: 'p1', _count: 1 }]);
    const r = await request(app).get(P);
    expect(r.status).toBe(200);
    expect(Array.isArray(r.body)).toBe(true);
    expect(r.body[0]).toMatchObject({ id: 'p1', progress: 50, completedIssues: 1 });
    expect(mockPrisma.project.count).not.toHaveBeenCalled();
    expect(mockPrisma.project.findMany.mock.calls[0][0].where).toEqual({ organizationId: 'org1' });
  });
  test('page/limit switches to an envelope; filters reach the query', async () => {
    as('VIEWER');
    mockPrisma.project.findMany.mockResolvedValue([]); mockPrisma.project.count.mockResolvedValue(25);
    const r = await request(app).get(`${P}?page=3&limit=10&status=ARCHIVED&q=dev&sort=name`);
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ items: [], total: 25, page: 3, limit: 10 });
    const args = mockPrisma.project.findMany.mock.calls[0][0];
    expect(args).toMatchObject({ skip: 20, take: 10, orderBy: [{ name: 'asc' }, { id: 'asc' }] });
    expect(args.where).toMatchObject({ organizationId: 'org1', status: 'ARCHIVED' });
  });
  test('invalid query -> 400', async () => {
    as('VIEWER');
    for (const qs of ['limit=1000', 'page=0', 'status=NOPE', 'sort=passwordHash']) expect((await request(app).get(`${P}?${qs}`)).status).toBe(400);
    expect(mockPrisma.project.findMany).not.toHaveBeenCalled();
  });
});

describe('POST /projects', () => {
  test('VIEWER and MEMBER are forbidden, and 403 wins over 400', async () => {
    for (const role of ['VIEWER', 'MEMBER']) {
      as(role);
      expect((await request(app).post(P).send({ name: 'Platform', key: 'DEV' })).status).toBe(403);
      expect((await request(app).post(P).send({})).status).toBe(403);
    }
    expect(mockPrisma.project.create).not.toHaveBeenCalled();
  });
  test('ADMIN creates in the URL org even if the body names another org', async () => {
    as('ADMIN'); mockPrisma.project.create.mockResolvedValue(project);
    const r = await request(app).post(P).send({ name: 'Platform', key: 'DEV', organizationId: 'evil', status: 'ARCHIVED' });
    expect(r.status).toBe(201);
    expect(mockPrisma.project.create.mock.calls[0][0].data).toMatchObject({ organizationId: 'org1', name: 'Platform', key: 'DEV' });
    expect(mockPrisma.project.create.mock.calls[0][0].data.status).toBeUndefined();
    expect(activityActions()).toEqual(['CREATED']);
  });
  test('validation and duplicate key', async () => {
    as('ADMIN');
    expect((await request(app).post(P).send({ name: 'Platform', key: 'bad' })).status).toBe(400);
    mockPrisma.project.create.mockRejectedValue({ code: 'P2002' });
    const r = await request(app).post(P).send({ name: 'Platform', key: 'DEV' });
    expect(r.status).toBe(409);
    expect(r.body.error.message).toMatch(/DEV/);
  });
});

describe('GET /projects/:id', () => {
  test('VIEWER gets details with progress and status breakdown', async () => {
    as('VIEWER');
    mockPrisma.project.findFirst.mockResolvedValue({ ...project, _count: { issues: 4, members: 2 } });
    mockPrisma.issue.groupBy.mockResolvedValue([{ status: 'DONE', _count: 1 }, { status: 'TODO', _count: 3 }]);
    const r = await request(app).get(`${P}/p1`);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ id: 'p1', progress: 25, issuesByStatus: { TODO: 3, DONE: 1 } });
  });
});

describe('PATCH /projects/:id', () => {
  test('MEMBER and VIEWER are forbidden', async () => {
    for (const role of ['VIEWER', 'MEMBER']) { as(role); expect((await request(app).patch(`${P}/p1`).send({ name: 'New name' })).status).toBe(403); }
    expect(mockPrisma.project.update).not.toHaveBeenCalled();
  });
  test('ADMIN updates; update is scoped by org; key / organizationId are ignored', async () => {
    as('ADMIN'); mockPrisma.project.update.mockResolvedValue({ ...project, name: 'New name' });
    const r = await request(app).patch(`${P}/p1`).send({ name: 'New name', key: 'HACK', organizationId: 'evil' });
    expect(r.status).toBe(200);
    expect(mockPrisma.project.update).toHaveBeenCalledWith({ where: { id: 'p1', organizationId: 'org1' }, data: { name: 'New name' } });
    expect(activityActions()).toEqual(['UPDATED']);
  });
  test('empty or invalid body -> 400', async () => {
    as('ADMIN');
    expect((await request(app).patch(`${P}/p1`).send({})).status).toBe(400);
    expect((await request(app).patch(`${P}/p1`).send({ status: 'DELETED' })).status).toBe(400);
  });
  test('archived project: edits -> 409, restore via status=ACTIVE works', async () => {
    as('ADMIN'); mockPrisma.project.findFirst.mockResolvedValue(archivedProject);
    expect((await request(app).patch(`${P}/p1`).send({ name: 'New name' })).status).toBe(409);
    mockPrisma.project.update.mockResolvedValue(project);
    const r = await request(app).patch(`${P}/p1`).send({ status: 'ACTIVE' });
    expect(r.status).toBe(200);
    expect(activityActions()).toEqual(['RESTORED']);
  });
});

describe('archive / restore / delete', () => {
  test('ADMIN archives then restores; MEMBER cannot', async () => {
    as('MEMBER');
    expect((await request(app).post(`${P}/p1/archive`)).status).toBe(403);
    expect((await request(app).post(`${P}/p1/restore`)).status).toBe(403);
    as('ADMIN'); mockPrisma.project.update.mockResolvedValue(archivedProject);
    const a = await request(app).post(`${P}/p1/archive`);
    expect([a.status, a.body.status]).toEqual([200, 'ARCHIVED']);
    expect(mockPrisma.project.update).toHaveBeenCalledWith({ where: { id: 'p1', organizationId: 'org1' }, data: { status: 'ARCHIVED' } });
    mockPrisma.project.findFirst.mockResolvedValue(archivedProject); mockPrisma.project.update.mockResolvedValue(project);
    expect((await request(app).post(`${P}/p1/restore`)).status).toBe(200);
    expect(activityActions()).toEqual(['ARCHIVED', 'RESTORED']);
  });
  test('archiving twice is a harmless no-op', async () => {
    as('ADMIN'); mockPrisma.project.findFirst.mockResolvedValue(archivedProject);
    const r = await request(app).post(`${P}/p1/archive`);
    expect(r.status).toBe(200);
    expect(mockPrisma.project.update).not.toHaveBeenCalled();
  });
  test('DELETE: MEMBER 403; ADMIN 204, scoped by org, logged', async () => {
    as('MEMBER');
    expect((await request(app).delete(`${P}/p1`)).status).toBe(403);
    as('ADMIN'); mockPrisma.project.delete.mockResolvedValue(project);
    expect((await request(app).delete(`${P}/p1`)).status).toBe(204);
    expect(mockPrisma.project.delete).toHaveBeenCalledWith({ where: { id: 'p1', organizationId: 'org1' } });
    expect(activityActions()).toEqual(['DELETED']);
  });
});

describe('project members', () => {
  const memberRow = { id: 'pm1', projectId: 'p1', membershipId: 'm2' };
  test('VIEWER can list (org-scoped); VIEWER/MEMBER cannot add or remove', async () => {
    as('VIEWER'); mockPrisma.projectMember.findMany.mockResolvedValue([memberRow]);
    expect((await request(app).get(`${P}/p1/members`)).status).toBe(200);
    expect(mockPrisma.projectMember.findMany.mock.calls[0][0].where).toEqual({ projectId: 'p1', project: { organizationId: 'org1' } });
    for (const role of ['VIEWER', 'MEMBER']) {
      as(role);
      expect((await request(app).post(`${P}/p1/members`).send({ membershipId: 'm2' })).status).toBe(403);
      expect((await request(app).delete(`${P}/p1/members/m2`)).status).toBe(403);
    }
  });
  test('add: membership of another org -> 400; ok -> 201; duplicate -> 409', async () => {
    as('ADMIN');
    mockPrisma.membership.findFirst.mockResolvedValue(null);
    expect((await request(app).post(`${P}/p1/members`).send({ membershipId: 'foreign' })).status).toBe(400);
    expect(mockPrisma.membership.findFirst).toHaveBeenCalledWith({ where: { id: 'foreign', organizationId: 'org1' } });
    mockPrisma.membership.findFirst.mockResolvedValue({ id: 'm2', userId: 'u2' });
    mockPrisma.projectMember.create.mockResolvedValue(memberRow);
    expect((await request(app).post(`${P}/p1/members`).send({ membershipId: 'm2' })).status).toBe(201);
    mockPrisma.projectMember.create.mockRejectedValue({ code: 'P2002' });
    expect((await request(app).post(`${P}/p1/members`).send({ membershipId: 'm2' })).status).toBe(409);
    expect((await request(app).post(`${P}/p1/members`).send({})).status).toBe(400);
  });
  test('remove: 404 when not a member, 204 otherwise; both scoped by org', async () => {
    as('ADMIN'); mockPrisma.projectMember.deleteMany.mockResolvedValue({ count: 0 });
    expect((await request(app).delete(`${P}/p1/members/m9`)).status).toBe(404);
    mockPrisma.projectMember.deleteMany.mockResolvedValue({ count: 1 });
    expect((await request(app).delete(`${P}/p1/members/m2`)).status).toBe(204);
    expect(mockPrisma.projectMember.deleteMany).toHaveBeenLastCalledWith({ where: { projectId: 'p1', membershipId: 'm2', project: { organizationId: 'org1' } } });
  });
  test('archived project: membership changes -> 409', async () => {
    as('ADMIN'); mockPrisma.project.findFirst.mockResolvedValue(archivedProject);
    expect((await request(app).post(`${P}/p1/members`).send({ membershipId: 'm2' })).status).toBe(409);
    expect((await request(app).delete(`${P}/p1/members/m2`)).status).toBe(409);
    expect(mockPrisma.projectMember.create).not.toHaveBeenCalled();
    expect(mockPrisma.projectMember.deleteMany).not.toHaveBeenCalled();
  });
});

describe('archived projects are read-only for issues', () => {
  test('reads pass through, writes are refused with 409; active projects are unaffected', async () => {
    as('MEMBER'); mockPrisma.project.findFirst.mockResolvedValue(archivedProject);
    expect((await request(app).get(`${P}/p1/issues`)).status).toBe(200);
    const w = await request(app).post(`${P}/p1/issues`).send({ title: 'x' });
    expect(w.status).toBe(409);
    expect(w.body.error.code).toBe('CONFLICT');
    mockPrisma.project.findFirst.mockResolvedValue(project);
    expect((await request(app).post(`${P}/p1/issues`).send({ title: 'x' })).status).toBe(201);
  });
});

describe('labels', () => {
  const label = { id: 'l1', organizationId: 'org1', name: 'bug', color: '#ff0000' };
  test('VIEWER lists (bare array, org-scoped); page/limit -> envelope; q filters', async () => {
    as('VIEWER'); mockPrisma.label.findMany.mockResolvedValue([label]);
    const r = await request(app).get(L);
    expect(Array.isArray(r.body)).toBe(true);
    expect(mockPrisma.label.findMany.mock.calls[0][0].where).toEqual({ organizationId: 'org1' });
    mockPrisma.label.count.mockResolvedValue(1);
    const p = await request(app).get(`${L}?page=1&limit=5&q=bu&withCounts=true`);
    expect(p.body).toEqual({ items: [label], total: 1, page: 1, limit: 5 });
    expect(mockPrisma.label.findMany.mock.calls[1][0]).toMatchObject({ skip: 0, take: 5, where: { organizationId: 'org1', name: { contains: 'bu', mode: 'insensitive' } }, include: { _count: { select: { issues: true } } } });
    expect((await request(app).get(`${L}?limit=999`)).status).toBe(400);
  });
  test('create: VIEWER 403; MEMBER 201 in the URL org; invalid color 400', async () => {
    as('VIEWER');
    expect((await request(app).post(L).send({ name: 'bug' })).status).toBe(403);
    as('MEMBER'); mockPrisma.label.findFirst.mockResolvedValue(null); mockPrisma.label.create.mockResolvedValue(label);
    const r = await request(app).post(L).send({ name: 'bug', color: '#ff0000', organizationId: 'evil' });
    expect(r.status).toBe(201);
    expect(mockPrisma.label.create).toHaveBeenCalledWith({ data: { organizationId: 'org1', name: 'bug', color: '#ff0000' } });
    expect((await request(app).post(L).send({ name: 'bug', color: 'red' })).status).toBe(400);
  });
  test('create: duplicate name (case-insensitive) -> 409', async () => {
    as('ADMIN'); mockPrisma.label.findFirst.mockResolvedValue({ ...label, name: 'Bug' });
    expect((await request(app).post(L).send({ name: 'bug' })).status).toBe(409);
    expect(mockPrisma.label.findFirst).toHaveBeenCalledWith({ where: { organizationId: 'org1', name: { equals: 'bug', mode: 'insensitive' } } });
    expect(mockPrisma.label.create).not.toHaveBeenCalled();
  });
  test('update/delete: MEMBER forbidden; ADMIN ok and keeps { ok: true }', async () => {
    as('MEMBER');
    expect((await request(app).patch(`${L}/l1`).send({ name: 'x' })).status).toBe(403);
    expect((await request(app).delete(`${L}/l1`)).status).toBe(403);
    as('ADMIN');
    mockPrisma.label.findFirst.mockResolvedValueOnce(label).mockResolvedValueOnce(null); // existing, then no name clash
    mockPrisma.label.update.mockResolvedValue({ ...label, name: 'defect' });
    const r = await request(app).patch(`${L}/l1`).send({ name: 'defect' });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ ok: true, label: { name: 'defect' } });
    expect(mockPrisma.label.update).toHaveBeenCalledWith({ where: { id: 'l1', organizationId: 'org1' }, data: { name: 'defect' } });
    mockPrisma.label.deleteMany.mockResolvedValue({ count: 1 });
    expect((await request(app).delete(`${L}/l1`)).status).toBe(204);
    expect(mockPrisma.label.deleteMany).toHaveBeenCalledWith({ where: { id: 'l1', organizationId: 'org1' } });
  });
  test('labels of another org can not be read, edited or deleted (404)', async () => {
    as('OWNER'); mockPrisma.label.findFirst.mockResolvedValue(null); mockPrisma.label.deleteMany.mockResolvedValue({ count: 0 });
    expect((await request(app).get(`${L}/foreign`)).status).toBe(404);
    expect((await request(app).patch(`${L}/foreign`).send({ name: 'x' })).status).toBe(404);
    expect((await request(app).delete(`${L}/foreign`)).status).toBe(404);
    expect(mockPrisma.label.findFirst).toHaveBeenCalledWith({ where: { id: 'foreign', organizationId: 'org1' }, include: { _count: { select: { issues: true } } } });
    expect(mockPrisma.label.update).not.toHaveBeenCalled();
  });
  test('empty patch -> 400', async () => {
    as('ADMIN');
    expect((await request(app).patch(`${L}/l1`).send({})).status).toBe(400);
  });
});
