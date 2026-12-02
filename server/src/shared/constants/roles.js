const ROLES = { OWNER: 'OWNER', ADMIN: 'ADMIN', MEMBER: 'MEMBER', VIEWER: 'VIEWER' };
const RANK = { VIEWER: 0, MEMBER: 1, ADMIN: 2, OWNER: 3 };
const atLeast = (role, min) => (RANK[role] ?? -1) >= RANK[min];
module.exports = { ROLES, RANK, atLeast };
