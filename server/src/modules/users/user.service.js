const repo = require('./user.repository');
const AppError = require('../../shared/errors/AppError');
module.exports = {
  async me(id) {
    const user = await repo.findById(id);
    if (!user) throw AppError.notFound('User not found');
    const ms = await repo.organizations(id);
    return { ...user, organizations: ms.map((m) => ({ id: m.organization.id, name: m.organization.name, slug: m.organization.slug, role: m.role })) };
  },
  // Whitelist: only profile fields can ever be written here (no email / password / verification flags).
  async update(id, { name, avatarUrl } = {}) {
    const data = {};
    if (name !== undefined) data.name = name;
    if (avatarUrl !== undefined) data.avatarUrl = avatarUrl;
    if (!Object.keys(data).length) throw AppError.badRequest('Provide at least one field to update');
    return repo.update(id, data);
  },
};
