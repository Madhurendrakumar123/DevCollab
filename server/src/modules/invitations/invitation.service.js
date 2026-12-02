const repo = require('./invitation.repository');
const membershipRepo = require('../memberships/membership.repository');
const authRepo = require('../auth/auth.repository');
const AppError = require('../../shared/errors/AppError');
const policy = require('../../policies/organization.policy');
const env = require('../../config/env');
const { randomToken, hashToken } = require('../../shared/utils/tokens');
const { sendEmail } = require('../../infrastructure/queue/email.queue');

const TTL_MS = 7 * 86_400_000;
// An invitation proves control of an inbox only if the account's email was itself verified; otherwise anyone
// could register the invited address and redeem a leaked link. Flip to false to allow unverified accounts.
const REQUIRE_VERIFIED_EMAIL = true;
const clientBase = () => env.CLIENT_URL.split(',')[0].trim().replace(/\/$/, '');

async function actorRoleOf(orgId, actor, tx) {
  const m = await membershipRepo.findByUser(orgId, actor.userId, tx);
  if (!m) throw AppError.notFound('Organization not found');
  return m.role;
}

module.exports = {
  async list(orgId) {
    await repo.expireStale(orgId);
    return repo.list(orgId);
  },

  async invite(actor, org, { email, role }) {
    // Check, then insert, under the org lock so concurrent invites for one address can't both succeed.
    const { inv, token } = await membershipRepo.withOrgLock(org.id, async (tx) => {
      const actorRole = await actorRoleOf(org.id, actor, tx); // authoritative role, not the request snapshot
      if (!policy.canInvite(actorRole, role)) throw AppError.forbidden('Cannot invite with this role');
      await repo.expireStale(org.id, tx);
      if (await repo.isMember(org.id, email, tx)) throw AppError.conflict('User is already a member');
      if (await repo.findPendingByEmail(org.id, email, tx)) throw AppError.conflict('A pending invitation already exists for this email');
      const t = randomToken();
      const created = await repo.create({ organizationId: org.id, email, role, tokenHash: hashToken(t), expiresAt: new Date(Date.now() + TTL_MS) }, tx);
      return { inv: created, token: t };
    });
    try {
      await sendEmail({ to: email, subject: `You're invited to ${org.name} on DevCollab`, text: `Accept: ${clientBase()}/invite?token=${token}` });
    } catch (e) {
      // Don't leave an unreachable PENDING invitation that would block re-inviting this address.
      await repo.revoke(org.id, inv.id);
      throw new AppError(502, 'Could not send the invitation email. Please try again.', 'EMAIL_FAILED');
    }
    return { id: inv.id, email: inv.email, role: inv.role, expiresAt: inv.expiresAt };
  },

  async revoke(actor, orgId, id) {
    const inv = await repo.find(orgId, id); // org-scoped: another tenant's invitation id is "not found"
    if (!inv || inv.status !== 'PENDING') throw AppError.notFound('Invitation not found');
    const actorRole = await actorRoleOf(orgId, actor);
    if (!policy.canManageInvitation(actorRole, inv.role)) throw AppError.forbidden('Cannot revoke this invitation');
    if (!(await repo.revoke(orgId, inv.id))) throw AppError.notFound('Invitation not found'); // lost a race with accept/expiry
  },

  // The invite is only redeemable by a signed-in account whose (verified) email it was sent to.
  async accept(user, token) {
    const inv = await repo.findByHash(hashToken(token));
    // Unknown, used, revoked and expired tokens are not distinguishable except "expired".
    if (!inv || inv.status !== 'PENDING' || inv.role === 'OWNER') throw AppError.badRequest('Invalid invitation');
    if (inv.expiresAt <= new Date()) { await repo.markExpired(inv.id); throw AppError.badRequest('Invitation expired'); }
    const u = await authRepo.findUserById(user.id);
    if (!u) throw AppError.unauthorized('Account not found');
    if (u.email.toLowerCase() !== inv.email.toLowerCase()) throw AppError.forbidden('This invitation was sent to a different email');
    if (REQUIRE_VERIFIED_EMAIL && !u.emailVerified) throw new AppError(403, 'Verify your email address before accepting this invitation', 'EMAIL_NOT_VERIFIED');
    const result = await repo.redeem(inv, u.id);
    if (result === 'ALREADY_MEMBER') throw AppError.conflict('You are already a member of this organization');
    if (result !== 'OK') throw AppError.badRequest('Invalid invitation');
    return { organizationId: inv.organizationId };
  },
};
