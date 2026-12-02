jest.mock('@prisma/client', () => ({ PrismaClient: class {} }));
const mockRepo = { calls: [] };
jest.mock('../../src/modules/users/user.repository', () => ({
  findById: async (id) => (id === 'u1' ? { id: 'u1', email: 'a@b.co', name: 'A', emailVerified: true } : null),
  update: async (id, data) => { mockRepo.calls.push({ id, data }); return { id, ...data }; },
  organizations: async () => [{ role: 'ADMIN', organization: { id: 'o1', name: 'Org', slug: 'org', secret: 'x' } }],
}));
const service = require('../../src/modules/users/user.service');

test('me returns profile + only the caller\'s org summaries, with no secrets', async () => {
  const me = await service.me('u1');
  expect(me.organizations).toEqual([{ id: 'o1', name: 'Org', slug: 'org', role: 'ADMIN' }]);
  expect(me).not.toHaveProperty('passwordHash');
});
test('me for a missing user is 404', async () => {
  await expect(service.me('nope')).rejects.toMatchObject({ status: 404 });
});
test('update whitelists profile fields only', async () => {
  await service.update('u1', { name: 'B', email: 'evil@x.co', passwordHash: 'h', emailVerified: true, id: 'u2' });
  expect(mockRepo.calls.pop()).toEqual({ id: 'u1', data: { name: 'B' } });
});
test('empty update is a 400', async () => {
  await expect(service.update('u1', { email: 'evil@x.co' })).rejects.toMatchObject({ status: 400 });
});
