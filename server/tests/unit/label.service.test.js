const mockRepo = {
  list: jest.fn(), count: jest.fn(), find: jest.fn(), findByName: jest.fn(),
  countInOrg: jest.fn(), create: jest.fn(), update: jest.fn(), remove: jest.fn(),
};
jest.mock('../../src/modules/labels/label.repository', () => mockRepo);
const service = require('../../src/modules/labels/label.service');

beforeEach(() => Object.values(mockRepo).forEach((f) => f.mockReset()));

describe('list', () => {
  test('unpaged: org-scoped, no count query', async () => {
    mockRepo.list.mockResolvedValue([{ id: 'l1' }]);
    expect(await service.list('org1', {}, null)).toEqual({ items: [{ id: 'l1' }], total: 1 });
    expect(mockRepo.list).toHaveBeenCalledWith({ organizationId: 'org1' }, {}, false);
    expect(mockRepo.count).not.toHaveBeenCalled();
  });
  test('search, paging and usage counts', async () => {
    mockRepo.list.mockResolvedValue([]); mockRepo.count.mockResolvedValue(7);
    const r = await service.list('org1', { q: 'bu', withCounts: 'true' }, { skip: 50, take: 50 });
    const where = { organizationId: 'org1', name: { contains: 'bu', mode: 'insensitive' } };
    expect(mockRepo.list).toHaveBeenCalledWith(where, { skip: 50, take: 50 }, true);
    expect(mockRepo.count).toHaveBeenCalledWith(where);
    expect(r.total).toBe(7);
  });
});

describe('get', () => {
  test('404 for a label of another organization (lookup is org-scoped)', async () => {
    mockRepo.find.mockResolvedValue(null);
    await expect(service.get('org1', 'foreign')).rejects.toMatchObject({ status: 404 });
    expect(mockRepo.find).toHaveBeenCalledWith('org1', 'foreign');
  });
});

describe('create', () => {
  test('uses the caller org; color is optional (DB default applies)', async () => {
    mockRepo.findByName.mockResolvedValue(null); mockRepo.create.mockResolvedValue({ id: 'l1' });
    await service.create('org1', { name: 'bug' });
    expect(mockRepo.create).toHaveBeenCalledWith({ organizationId: 'org1', name: 'bug' });
    await service.create('org1', { name: 'ui', color: '#00ff00' });
    expect(mockRepo.create).toHaveBeenLastCalledWith({ organizationId: 'org1', name: 'ui', color: '#00ff00' });
  });
  test('case-insensitive duplicate -> 409 before writing; DB race (P2002) -> 409 too', async () => {
    mockRepo.findByName.mockResolvedValue({ id: 'l0', name: 'Bug' });
    await expect(service.create('org1', { name: 'bug' })).rejects.toMatchObject({ status: 409 });
    expect(mockRepo.create).not.toHaveBeenCalled();
    mockRepo.findByName.mockResolvedValue(null); mockRepo.create.mockRejectedValue({ code: 'P2002' });
    await expect(service.create('org1', { name: 'bug' })).rejects.toMatchObject({ status: 409 });
  });
});

describe('update', () => {
  test('404 for unknown / foreign labels, never writes', async () => {
    mockRepo.find.mockResolvedValue(null);
    await expect(service.update('org1', 'foreign', { name: 'x' })).rejects.toMatchObject({ status: 404 });
    expect(mockRepo.update).not.toHaveBeenCalled();
  });
  test('rename checks duplicates excluding itself; only provided fields are written', async () => {
    mockRepo.find.mockResolvedValue({ id: 'l1', name: 'bug' });
    mockRepo.findByName.mockResolvedValue(null); mockRepo.update.mockResolvedValue({ id: 'l1', name: 'Bug' });
    await service.update('org1', 'l1', { name: 'Bug' });
    expect(mockRepo.findByName).toHaveBeenCalledWith('org1', 'Bug', 'l1');
    expect(mockRepo.update).toHaveBeenCalledWith('org1', 'l1', { name: 'Bug' });
    await service.update('org1', 'l1', { color: '#112233' });
    expect(mockRepo.update).toHaveBeenLastCalledWith('org1', 'l1', { color: '#112233' });
  });
  test('renaming onto another label -> 409', async () => {
    mockRepo.find.mockResolvedValue({ id: 'l1', name: 'bug' });
    mockRepo.findByName.mockResolvedValue({ id: 'l2', name: 'feature' });
    await expect(service.update('org1', 'l1', { name: 'feature' })).rejects.toMatchObject({ status: 409 });
    expect(mockRepo.update).not.toHaveBeenCalled();
  });
});

describe('remove', () => {
  test('org-scoped delete; 404 when nothing matched', async () => {
    mockRepo.remove.mockResolvedValue({ count: 0 });
    await expect(service.remove('org1', 'foreign')).rejects.toMatchObject({ status: 404 });
    expect(mockRepo.remove).toHaveBeenCalledWith('org1', 'foreign');
    mockRepo.remove.mockResolvedValue({ count: 1 });
    await expect(service.remove('org1', 'l1')).resolves.toBeUndefined();
  });
});

describe('assertBelongToOrg (cross-tenant guard for other modules)', () => {
  test('passes when every distinct id is in the org; empty input needs no query', async () => {
    await service.assertBelongToOrg('org1', []);
    await service.assertBelongToOrg('org1');
    expect(mockRepo.countInOrg).not.toHaveBeenCalled();
    mockRepo.countInOrg.mockResolvedValue(2);
    await expect(service.assertBelongToOrg('org1', ['a', 'b', 'a'])).resolves.toBeUndefined();
    expect(mockRepo.countInOrg).toHaveBeenCalledWith('org1', ['a', 'b']);
  });
  test('rejects when any id belongs to another org', async () => {
    mockRepo.countInOrg.mockResolvedValue(1);
    await expect(service.assertBelongToOrg('org1', ['a', 'foreign'])).rejects.toMatchObject({ status: 400 });
  });
});
