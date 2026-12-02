const repo = require('./activity.repository');
module.exports = {
  // Pass a transaction client as `db` to make the log entry commit (or roll back) together with the change it describes.
  record: ({ organizationId, actorId, entityType, entityId, action, metadata }, db) => {
    if (!organizationId || !entityType || !entityId || !action) throw new Error('activity.record: organizationId, entityType, entityId and action are required');
    return repo.create({ organizationId, actorId: actorId ?? null, entityType, entityId, action, ...(metadata !== undefined && { metadata }) }, db);
  },
  list: (orgId, q) => repo.list(orgId, q),
};
