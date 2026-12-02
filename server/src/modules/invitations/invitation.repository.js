const prisma = require('../../infrastructure/database/prisma');
const db = (tx) => tx || prisma;
const live = () => ({ status: 'PENDING', expiresAt: { gt: new Date() } });

module.exports = {
  // Only invitations that can still be accepted.
  list: (organizationId) => prisma.invitation.findMany({ where: { organizationId, ...live() }, select: { id: true, email: true, role: true, expiresAt: true, createdAt: true }, orderBy: { createdAt: 'desc' } }),
  // Keeps stored statuses honest: PENDING rows past their expiry become EXPIRED.
  expireStale: (organizationId, tx) => db(tx).invitation.updateMany({ where: { organizationId, status: 'PENDING', expiresAt: { lte: new Date() } }, data: { status: 'EXPIRED' } }),
  findPendingByEmail: (organizationId, email, tx) => db(tx).invitation.findFirst({ where: { organizationId, email: { equals: email, mode: 'insensitive' }, ...live() } }),
  create: (data, tx) => db(tx).invitation.create({ data }),
  findByHash: (tokenHash) => prisma.invitation.findUnique({ where: { tokenHash } }),
  find: (organizationId, id) => prisma.invitation.findFirst({ where: { id, organizationId } }),
  setStatus: (id, status) => prisma.invitation.update({ where: { id }, data: { status } }),
  // Atomic PENDING -> REVOKED; returns how many rows changed (0 = already accepted/expired/revoked).
  revoke: async (organizationId, id) => (await prisma.invitation.updateMany({ where: { id, organizationId, status: 'PENDING' }, data: { status: 'REVOKED' } })).count,
  markExpired: (id) => prisma.invitation.updateMany({ where: { id, status: 'PENDING' }, data: { status: 'EXPIRED' } }),
  isMember: (organizationId, email, tx) => db(tx).membership.findFirst({ where: { organizationId, user: { email: { equals: email, mode: 'insensitive' } } } }),
  // Single-use redemption: the conditional update and the membership insert commit together or not at all,
  // so two concurrent accepts can never both succeed and a failed insert never burns the invitation.
  redeem: (inv, userId) => prisma.$transaction(async (tx) => {
    if (await tx.membership.findUnique({ where: { userId_organizationId: { userId, organizationId: inv.organizationId } } })) return 'ALREADY_MEMBER';
    const { count } = await tx.invitation.updateMany({ where: { id: inv.id, ...live() }, data: { status: 'ACCEPTED' } });
    if (count !== 1) return 'GONE';
    await tx.membership.create({ data: { organizationId: inv.organizationId, userId, role: inv.role } });
    return 'OK';
  }),
};
