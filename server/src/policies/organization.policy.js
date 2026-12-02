const { atLeast } = require('../shared/constants/roles');

// Single source of truth for organization-level permissions (enforced server-side).
// The client mirrors canAssignRole in client/src/utils/constants.ts: keep them in sync.
const canAssignRole = (actorRole, targetCurrentRole, newRole) => {
  if (!atLeast(actorRole, 'ADMIN')) return false;
  if (actorRole === 'OWNER') return true;
  // Admins cannot grant or modify OWNER, and cannot touch someone of equal/higher rank.
  return newRole !== 'OWNER' && targetCurrentRole !== 'OWNER' && targetCurrentRole !== 'ADMIN';
};

module.exports = {
  canView: (role) => atLeast(role, 'VIEWER'),
  canManageMembers: (role) => atLeast(role, 'ADMIN'),
  canManageSettings: (role) => atLeast(role, 'ADMIN'),
  canDelete: (role) => role === 'OWNER',
  canAssignRole,

  // Any member may leave. Removing someone else follows the same rank rules as changing their role.
  canRemoveMember: (actorRole, targetRole, isSelf) => isSelf || canAssignRole(actorRole, targetRole, targetRole),

  // Invitations can never mint an OWNER (ownership is only granted through an explicit role change by an owner).
  canInvite: (actorRole, role) => role !== 'OWNER' && canAssignRole(actorRole, 'MEMBER', role),

  // You may revoke exactly the invitations you were allowed to create.
  canManageInvitation: (actorRole, invitationRole) => invitationRole !== 'OWNER' ? canAssignRole(actorRole, 'MEMBER', invitationRole) : actorRole === 'OWNER',
};
