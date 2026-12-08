const repo = require('./membership.repository');
const AppError = require('../../shared/errors/AppError');
const policy = require('../../policies/organization.policy');
const outboxRepo = require('../../infrastructure/outbox/outbox.repository');
const { revokeRealtime } = require('../../infrastructure/outbox/outbox.events');

// The role used for authorization is re-read INSIDE the org lock, not taken from req.membership:
// the request-time snapshot may be stale if the actor was demoted/removed a moment ago.
async function currentActorRole(orgId, actor, tx) {
  const m = await repo.findByUser(orgId, actor.userId, tx);
  if (!m) throw AppError.notFound('Organization not found');
  return m.role;
}
const LAST_OWNER = 'Organization needs at least one owner';

module.exports = {
  list: (orgId) => repo.list(orgId),

  changeRole: (actor, orgId, membershipId, newRole) => repo.withOrgLock(orgId, async (tx) => {
    const actorRole = await currentActorRole(orgId, actor, tx);
    const target = await repo.find(orgId, membershipId, tx); // org-scoped: another tenant's membership id is simply "not found"
    if (!target) throw AppError.notFound('Member not found');
    if (!policy.canAssignRole(actorRole, target.role, newRole)) throw AppError.forbidden('Cannot assign this role');
    if (target.role === newRole) return target;
    if (target.role === 'OWNER' && (await repo.countOwners(orgId, tx)) <= 1) throw AppError.badRequest(LAST_OWNER);
    return repo.updateRole(orgId, target.id, newRole, tx);
  }),

  remove: (actor, orgId, membershipId) => repo.withOrgLock(orgId, async (tx) => {
    const actorRole = await currentActorRole(orgId, actor, tx);
    const target = await repo.find(orgId, membershipId, tx);
    if (!target) throw AppError.notFound('Member not found');
    if (!policy.canRemoveMember(actorRole, target.role, target.userId === actor.userId)) throw AppError.forbidden('Cannot remove this member');
    if (target.role === 'OWNER' && (await repo.countOwners(orgId, tx)) <= 1) throw AppError.badRequest(LAST_OWNER);
    await repo.remove(orgId, target.id, tx); // project memberships cascade with the membership row
    // Revoke live realtime access. Written in the SAME transaction (committed iff the removal is) and published by the
    // outbox worker, which retries until Redis / the local server accepts it. It drops every socket of that user
    // (on every API instance) from this organization's room only.
    await outboxRepo.create(tx, revokeRealtime(orgId, target.userId));
  }),
};
