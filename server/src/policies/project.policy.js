const { atLeast } = require('../shared/constants/roles');

// Single source of truth for project access. Rules are expressed as the minimum ORGANIZATION role:
// ProjectMember is a roster only (the schema has no per-project role), so the org role is the only
// access dimension. Routes pass MIN_ROLE.* to authorizeOrganization(); the predicates below reuse the
// same table so route checks and programmatic checks cannot drift apart.
const MIN_ROLE = Object.freeze({
  view: 'VIEWER', viewMembers: 'VIEWER',
  create: 'ADMIN', update: 'ADMIN', archive: 'ADMIN', delete: 'ADMIN', manageMembers: 'ADMIN',
});

const isArchived = (project) => project?.status === 'ARCHIVED';

module.exports = {
  MIN_ROLE,
  canView: (role) => atLeast(role, MIN_ROLE.view),
  canCreate: (role) => atLeast(role, MIN_ROLE.create),
  canUpdate: (role) => atLeast(role, MIN_ROLE.update),
  canArchive: (role) => atLeast(role, MIN_ROLE.archive),
  canDelete: (role) => atLeast(role, MIN_ROLE.delete),
  canViewMembers: (role) => atLeast(role, MIN_ROLE.viewMembers),
  canManageMembers: (role) => atLeast(role, MIN_ROLE.manageMembers),
  // An archived project is read-only. Other modules that write project content (issues) should check this.
  isArchived,
  isWritable: (project) => !isArchived(project),
};
