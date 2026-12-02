const repo = require('./organization.repository');
const { slugify } = require('../../shared/utils/slug');
const { randomToken } = require('../../shared/utils/tokens');

const MAX_SLUG_ATTEMPTS = 5;

module.exports = {
  // The creator becomes OWNER in the same write (nested create), so an org never exists without an owner.
  async create(userId, name) {
    const base = slugify(name);
    let slug = (await repo.slugExists(base)) ? `${base}-${randomToken(3)}` : base;
    for (let attempt = 1; ; attempt += 1) {
      try { return await repo.create(name, slug, userId); } catch (e) {
        // Two concurrent creations can pass slugExists together; the unique index decides. Retry with a suffix.
        if (e.code !== 'P2002' || attempt >= MAX_SLUG_ATTEMPTS) throw e;
        slug = `${base}-${randomToken(3)}`;
      }
    }
  },
  // Whitelist fields explicitly: never pass a request body straight to Prisma.
  update: (id, { name }) => repo.update(id, { name }),
  remove: (id) => repo.remove(id),
};
