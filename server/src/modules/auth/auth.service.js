const AppError = require('../../shared/errors/AppError');
const { randomToken, hashToken } = require('../../shared/utils/tokens');
const { passwordProblem } = require('./auth.password');

const DAY = 86_400_000;
const clip = (v, n) => (typeof v === 'string' ? v.slice(0, n) : undefined);
const normEmail = (e) => String(e).trim().toLowerCase();
const publicUser = (u) => ({ id: u.id, email: u.email, name: u.name, emailVerified: u.emailVerified, avatarUrl: u.avatarUrl });

// Dependencies are injectable for tests; defaults are resolved lazily so requiring this file is cheap.
function createAuthService(overrides = {}) {
  const repo = overrides.repo || require('./auth.repository');
  const sendEmail = overrides.sendEmail || require('../../infrastructure/queue/email.queue').sendEmail;
  const logger = overrides.logger || require('../../config/logger');
  const bcrypt = overrides.bcrypt || require('bcryptjs');
  const jwt = overrides.jwt || require('jsonwebtoken');
  const config = overrides.config || require('./auth.config');
  const now = overrides.now || (() => Date.now());

  const hashPassword = (pw) => bcrypt.hash(pw, config.bcryptRounds);
  let dummy;
  // Compared against when the email is unknown so response time doesn't reveal whether an account exists.
  const dummyHash = () => (dummy ||= hashPassword(randomToken(8)));

  const signAccess = (user, session) => jwt.sign({ email: user.email, sid: session.id }, config.jwtAccessSecret, {
    subject: user.id, expiresIn: config.jwtAccessTtl, algorithm: 'HS256',
  });

  async function issueSession(user, meta = {}) {
    const refreshToken = randomToken(48);
    const session = await repo.createSession({
      userId: user.id,
      refreshTokenHash: hashToken(refreshToken),
      userAgent: clip(meta.userAgent, 512),
      ip: clip(meta.ip, 64),
      expiresAt: new Date(now() + config.refreshTtlDays * DAY),
    });
    return { accessToken: signAccess(user, session), refreshToken, user: publicUser(user) };
  }

  // Email delivery must never change the outcome of the request (and must not leak account existence).
  async function mail(user, type, ttlMs, subject, path) {
    try {
      const token = randomToken();
      await repo.replaceAuthToken(user.id, type, hashToken(token), new Date(now() + ttlMs));
      await sendEmail({ to: user.email, subject, text: `${subject}: ${config.primaryClientUrl}${path}?token=${token}` });
      return true;
    } catch (err) {
      logger.error({ userId: user.id, type, err: err.message }, 'auth email failed');
      return false;
    }
  }
  const sendVerification = (u) => mail(u, 'EMAIL_VERIFY', 2 * DAY, 'Verify your DevCollab email', '/verify-email');

  const sessionFor = async (userId, refreshToken) => {
    if (typeof refreshToken !== 'string' || !refreshToken) return null;
    const s = await repo.findSessionByHash(hashToken(refreshToken));
    return s && s.userId === userId && !s.revokedAt ? s : null;
  };

  return {
    async register({ email, name, password }, meta) {
      email = normEmail(email);
      if (await repo.findUserByEmail(email)) throw AppError.conflict('Email already registered');
      const problem = passwordProblem(password, { email, name });
      if (problem) throw AppError.badRequest(problem);
      const user = await repo.createUser({ email, name, passwordHash: await hashPassword(password) });
      await sendVerification(user);
      return issueSession(user, meta);
    },

    async login({ email, password }, meta) {
      const user = await repo.findUserByEmail(normEmail(email));
      const ok = await bcrypt.compare(password, user ? user.passwordHash : await dummyHash());
      if (!user || !ok) throw AppError.unauthorized('Invalid email or password');
      return issueSession(user, meta);
    },

    // Rotation: every refresh token works once. `revokedAt` on a session means "already rotated".
    // Re-presenting a rotated token later than the grace window is treated as theft and ends every
    // live session of that user; inside the window it is a benign race (two tabs) and is just refused.
    async refresh(refreshToken, meta) {
      if (typeof refreshToken !== 'string' || !refreshToken) throw AppError.unauthorized('Missing refresh token');
      const session = await repo.findSessionByHash(hashToken(refreshToken));
      if (!session) throw AppError.unauthorized('Invalid refresh token');
      if (session.revokedAt) {
        if (now() - new Date(session.revokedAt).getTime() > config.reuseGraceMs) {
          await repo.deleteUserSessions(session.userId);
          logger.warn({ userId: session.userId, sessionId: session.id }, 'refresh token reuse detected; sessions revoked');
          throw AppError.unauthorized('Refresh token reuse detected');
        }
        throw AppError.unauthorized('Refresh token already used');
      }
      if (new Date(session.expiresAt).getTime() <= now()) throw AppError.unauthorized('Session expired');
      const user = await repo.findUserById(session.userId);
      if (!user) throw AppError.unauthorized('Invalid refresh token');
      // Atomic: if a concurrent request rotated it first we lose the race and are refused.
      if (!(await repo.rotateSession(session.id))) throw AppError.unauthorized('Refresh token already used');
      return issueSession(user, meta);
    },

    async logout(refreshToken) {
      if (typeof refreshToken !== 'string' || !refreshToken) return;
      const s = await repo.findSessionByHash(hashToken(refreshToken));
      if (s && !s.revokedAt) await repo.deleteUserSession(s.userId, s.id);
    },

    async verifyEmail(token) {
      const userId = await repo.verifyEmailWithToken(hashToken(token));
      if (!userId) throw AppError.badRequest('Invalid or expired token');
    },

    async resendVerification(userId) {
      const user = await repo.findUserById(userId);
      if (!user) throw AppError.unauthorized('Invalid session');
      if (user.emailVerified) return { alreadyVerified: true };
      await sendVerification(user);
      return { alreadyVerified: false };
    },

    async forgotPassword(email) {
      const user = await repo.findUserByEmail(normEmail(email));
      if (!user) return; // silent: never reveal whether the email exists
      await mail(user, 'PASSWORD_RESET', 3_600_000, 'Reset your DevCollab password', '/reset-password');
    },

    async resetPassword({ token, password }) {
      const tokenHash = hashToken(token);
      // Cheap existence check first so junk tokens don't cost a bcrypt round.
      if (!(await repo.findAuthToken(tokenHash, 'PASSWORD_RESET'))) throw AppError.badRequest('Invalid or expired token');
      const userId = await repo.resetPasswordWithToken(tokenHash, await hashPassword(password));
      if (!userId) throw AppError.badRequest('Invalid or expired token');
    },

    // The user id comes from the verified access token, never from the request body.
    async changePassword(userId, { currentPassword, newPassword }, currentRefreshToken) {
      const user = await repo.findUserById(userId);
      if (!user) throw AppError.unauthorized('Invalid session');
      if (!(await bcrypt.compare(currentPassword, user.passwordHash))) throw AppError.badRequest('Current password is incorrect');
      if (currentPassword === newPassword) throw AppError.badRequest('New password must differ from the current one');
      const problem = passwordProblem(newPassword, { email: user.email, name: user.name });
      if (problem) throw AppError.badRequest(problem);
      await repo.updateUser(user.id, { passwordHash: await hashPassword(newPassword) });
      const keep = await sessionFor(user.id, currentRefreshToken);
      await repo.deleteUserSessions(user.id, keep?.id); // every other device is signed out
      return { keptCurrentSession: Boolean(keep) };
    },

    async listSessions(userId, currentRefreshToken) {
      const current = await sessionFor(userId, currentRefreshToken);
      return (await repo.listActiveSessions(userId)).map((s) => ({ ...s, current: s.id === current?.id }));
    },

    async revokeSession(userId, sessionId, currentRefreshToken) {
      const current = await sessionFor(userId, currentRefreshToken);
      if ((await repo.deleteUserSession(userId, sessionId)) === 0) throw AppError.notFound('Session not found');
      return { revokedCurrent: current?.id === sessionId };
    },

    async revokeAllSessions(userId) {
      return { revoked: await repo.deleteUserSessions(userId) };
    },

    // Meant for a scheduled job (see README); not wired automatically because src/jobs is outside this module.
    purgeExpired: () => repo.purgeExpired(new Date(now())),
  };
}

const METHODS = ['register', 'login', 'refresh', 'logout', 'verifyEmail', 'resendVerification', 'forgotPassword',
  'resetPassword', 'changePassword', 'listSessions', 'revokeSession', 'revokeAllSessions', 'purgeExpired'];
let instance;
const lazy = Object.fromEntries(METHODS.map((m) => [m, (...args) => (instance ||= createAuthService())[m](...args)]));

module.exports = { ...lazy, createAuthService };
