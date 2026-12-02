const { atLeast } = require('../shared/constants/roles');
module.exports = {
  canView: (role) => atLeast(role, 'VIEWER'),
  canCreate: (role) => atLeast(role, 'MEMBER'),
  canUpdate: (role) => atLeast(role, 'MEMBER'), // includes status changes and kanban moves
  canComment: (role) => atLeast(role, 'MEMBER'),
  // Admins/owners can delete any issue; members only the ones they reported. Never true without a known actor.
  canDelete: (role, issue, userId) => atLeast(role, 'ADMIN') || (atLeast(role, 'MEMBER') && Boolean(userId) && issue?.reporterId === userId),
};
