const prisma = require('../../infrastructure/database/prisma');

// Session semantics (no schema change needed):
//   revokedAt != null  -> the token was CONSUMED BY ROTATION. Presenting it again is a reuse signal.
//   any other revocation (logout, revoke, password change/reset) DELETES the row, so an old device
//   whose session was ended on purpose is never mistaken for a thief.
const activeSession = (now) => ({ revokedAt: null, expiresAt: { gt: now } });

// Single-use token consumption. The guarded updateMany makes this atomic: of two concurrent callers
// only one sees count === 1 (Postgres re-checks the WHERE clause after the row lock is released).
async function consumeToken(tx, tokenHash, type) {
  const now = new Date();
  const t = await tx.authToken.findFirst({ where: { tokenHash, type, usedAt: null, expiresAt: { gt: now } } });
  if (!t) return null;
  const { count } = await tx.authToken.updateMany({ where: { id: t.id, usedAt: null }, data: { usedAt: now } });
  return count === 1 ? t : null;
}

module.exports = {
  // ---- users (existing exports, used by invitations too) ----
  findUserByEmail: (email) => prisma.user.findUnique({ where: { email } }),
  findUserById: (id) => prisma.user.findUnique({ where: { id } }),
  createUser: (data) => prisma.user.create({ data }),
  updateUser: (id, data) => prisma.user.update({ where: { id }, data }),

  // ---- sessions ----
  createSession: (data) => prisma.session.create({ data }),
  findSessionByHash: (refreshTokenHash) => prisma.session.findUnique({ where: { refreshTokenHash } }),
  // Legacy helpers kept for compatibility; the service no longer uses them.
  revokeSession: (id) => prisma.session.update({ where: { id }, data: { revokedAt: new Date() } }),
  revokeAllSessions: (userId) => prisma.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } }),

  /** Atomically marks a session as rotated. Returns true only for the single caller that won. */
  async rotateSession(id) {
    const { count } = await prisma.session.updateMany({ where: { id, revokedAt: null }, data: { revokedAt: new Date() } });
    return count === 1;
  },
  listActiveSessions: (userId) => prisma.session.findMany({
    where: { userId, ...activeSession(new Date()) },
    orderBy: { createdAt: 'desc' },
    select: { id: true, userAgent: true, ip: true, createdAt: true, expiresAt: true },
  }),
  /** Ends one of the user's own sessions (ownership enforced in the WHERE). Returns rows removed. */
  async deleteUserSession(userId, id) {
    return (await prisma.session.deleteMany({ where: { id, userId } })).count;
  },
  /** Ends all live sessions of a user, optionally keeping one. Rotated rows are kept as reuse evidence. */
  async deleteUserSessions(userId, exceptId) {
    return (await prisma.session.deleteMany({ where: { userId, revokedAt: null, ...(exceptId ? { id: { not: exceptId } } : {}) } })).count;
  },
  async purgeExpired(now = new Date()) {
    const sessions = await prisma.session.deleteMany({ where: { expiresAt: { lt: now } } });
    const tokens = await prisma.authToken.deleteMany({ where: { expiresAt: { lt: new Date(now.getTime() - 7 * 86_400_000) } } });
    return { sessions: sessions.count, tokens: tokens.count };
  },

  // ---- single-use email tokens ----
  createAuthToken: (data) => prisma.authToken.create({ data }),
  findAuthToken: (tokenHash, type) => prisma.authToken.findFirst({ where: { tokenHash, type, usedAt: null, expiresAt: { gt: new Date() } } }),
  markTokenUsed: (id) => prisma.authToken.update({ where: { id }, data: { usedAt: new Date() } }),
  /** Issues a new token and invalidates the user's earlier unused tokens of that type. */
  replaceAuthToken: (userId, type, tokenHash, expiresAt) => prisma.$transaction([
    prisma.authToken.updateMany({ where: { userId, type, usedAt: null }, data: { usedAt: new Date() } }),
    prisma.authToken.create({ data: { userId, type, tokenHash, expiresAt } }),
  ]),
  /** Consumes an EMAIL_VERIFY token and marks the user verified, atomically. Returns userId or null. */
  verifyEmailWithToken: (tokenHash) => prisma.$transaction(async (tx) => {
    const t = await consumeToken(tx, tokenHash, 'EMAIL_VERIFY');
    if (!t) return null;
    await tx.user.update({ where: { id: t.userId }, data: { emailVerified: true } });
    return t.userId;
  }),
  /** Consumes a PASSWORD_RESET token, sets the password and ends every live session, atomically. */
  resetPasswordWithToken: (tokenHash, passwordHash) => prisma.$transaction(async (tx) => {
    const t = await consumeToken(tx, tokenHash, 'PASSWORD_RESET');
    if (!t) return null;
    const now = new Date();
    await tx.user.update({ where: { id: t.userId }, data: { passwordHash } });
    await tx.session.deleteMany({ where: { userId: t.userId, revokedAt: null } });
    await tx.authToken.updateMany({ where: { userId: t.userId, type: 'PASSWORD_RESET', usedAt: null }, data: { usedAt: now } });
    return t.userId;
  }),
};
