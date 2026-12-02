const { atLeast } = require('../shared/constants/roles');

// Labels are organization-wide. Minimum ORGANIZATION role per action (see project.policy.js for the pattern).
const MIN_ROLE = Object.freeze({ view: 'VIEWER', create: 'MEMBER', update: 'ADMIN', delete: 'ADMIN' });

module.exports = {
  MIN_ROLE,
  canView: (role) => atLeast(role, MIN_ROLE.view),
  canCreate: (role) => atLeast(role, MIN_ROLE.create),
  canUpdate: (role) => atLeast(role, MIN_ROLE.update),
  canDelete: (role) => atLeast(role, MIN_ROLE.delete),
};
