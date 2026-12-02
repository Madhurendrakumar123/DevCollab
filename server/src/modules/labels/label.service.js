const repo = require('./label.repository');
const AppError = require('../../shared/errors/AppError');

const buildWhere = (orgId, { q } = {}) => ({ organizationId: orgId, ...(q && { name: { contains: q, mode: 'insensitive' } }) });
const duplicate = (name) => AppError.conflict(`A label named "${name}" already exists`);
const asDuplicate = (e, name) => (e?.code === 'P2002' ? duplicate(name) : e); // DB unique index backs the pre-check against races

module.exports = {
  // pg = { skip, take } when the caller asked for a page; otherwise everything (legacy behaviour).
  async list(orgId, query = {}, pg) {
    const where = buildWhere(orgId, query);
    const [items, total] = await Promise.all([
      repo.list(where, pg ? { skip: pg.skip, take: pg.take } : {}, query.withCounts === 'true'),
      pg ? repo.count(where) : null,
    ]);
    return { items, total: total ?? items.length };
  },

  async get(orgId, id) {
    const label = await repo.find(orgId, id);
    if (!label) throw AppError.notFound('Label not found');
    return label;
  },

  async create(orgId, { name, color }) {
    if (await repo.findByName(orgId, name)) throw duplicate(name);
    try { return await repo.create({ organizationId: orgId, name, ...(color && { color }) }); } catch (e) { throw asDuplicate(e, name); }
  },

  async update(orgId, id, { name, color }) {
    await this.get(orgId, id); // 404 for unknown ids and for labels of other organizations
    if (name !== undefined && (await repo.findByName(orgId, name, id))) throw duplicate(name);
    try { return await repo.update(orgId, id, { ...(name !== undefined && { name }), ...(color !== undefined && { color }) }); } catch (e) { throw asDuplicate(e, name); }
  },

  async remove(orgId, id) {
    const r = await repo.remove(orgId, id); // issue links cascade (IssueLabel onDelete: Cascade)
    if (!r.count) throw AppError.notFound('Label not found');
  },

  // For other modules: every id must be a label of THIS organization (ids are de-duplicated first).
  async assertBelongToOrg(orgId, labelIds = []) {
    const ids = [...new Set(labelIds)];
    if (ids.length && (await repo.countInOrg(orgId, ids)) !== ids.length) throw AppError.badRequest('Invalid label');
  },
};
