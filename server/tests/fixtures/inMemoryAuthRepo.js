// In-memory stand-in for modules/auth/auth.repository.js with the same observable semantics.
let seq = 0;
const id = (p) => `${p}_${++seq}`;

function createInMemoryAuthRepo() {
  const s = { users: [], sessions: [], tokens: [] };
  const clone = (x) => (x ? { ...x } : x);
  const repo = {
    __state: s,
    __reset() { s.users.length = 0; s.sessions.length = 0; s.tokens.length = 0; },
    async findUserByEmail(email) { return clone(s.users.find((u) => u.email === email)) || null; },
    async findUserById(i) { return clone(s.users.find((u) => u.id === i)) || null; },
    async createUser(d) {
      if (s.users.some((u) => u.email === d.email)) throw Object.assign(new Error('unique'), { code: 'P2002' });
      const u = { id: id('u'), emailVerified: false, avatarUrl: null, createdAt: new Date(), ...d }; s.users.push(u); return clone(u);
    },
    async updateUser(i, d) { Object.assign(s.users.find((u) => u.id === i), d); return clone(s.users.find((u) => u.id === i)); },
    async createSession(d) { const x = { id: id('s'), revokedAt: null, createdAt: new Date(), ...d }; s.sessions.push(x); return clone(x); },
    async findSessionByHash(h) { return clone(s.sessions.find((x) => x.refreshTokenHash === h)) || null; },
    async rotateSession(i) { const x = s.sessions.find((y) => y.id === i); if (!x || x.revokedAt) return false; x.revokedAt = new Date(); return true; },
    async listActiveSessions(u) {
      return s.sessions.filter((x) => x.userId === u && !x.revokedAt && x.expiresAt > new Date())
        .map(({ id: i, userAgent, ip, createdAt, expiresAt }) => ({ id: i, userAgent, ip, createdAt, expiresAt }));
    },
    async deleteUserSession(u, i) { const n = s.sessions.length; s.sessions = s.sessions.filter((x) => !(x.id === i && x.userId === u)); return n - s.sessions.length; },
    async deleteUserSessions(u, except) {
      const n = s.sessions.length;
      s.sessions = s.sessions.filter((x) => !(x.userId === u && !x.revokedAt && x.id !== except));
      return n - s.sessions.length;
    },
    async purgeExpired(now = new Date()) { const n = s.sessions.length; s.sessions = s.sessions.filter((x) => x.expiresAt >= now); return { sessions: n - s.sessions.length, tokens: 0 }; },
    async findAuthToken(h, type) { return clone(s.tokens.find((t) => t.tokenHash === h && t.type === type && !t.usedAt && t.expiresAt > new Date())) || null; },
    async replaceAuthToken(userId, type, tokenHash, expiresAt) {
      s.tokens.filter((t) => t.userId === userId && t.type === type && !t.usedAt).forEach((t) => { t.usedAt = new Date(); });
      s.tokens.push({ id: id('t'), userId, type, tokenHash, expiresAt, usedAt: null });
    },
    _consume(h, type) { const t = s.tokens.find((x) => x.tokenHash === h && x.type === type && !x.usedAt && x.expiresAt > new Date()); if (t) t.usedAt = new Date(); return t || null; },
    async verifyEmailWithToken(h) { const t = repo._consume(h, 'EMAIL_VERIFY'); if (!t) return null; await repo.updateUser(t.userId, { emailVerified: true }); return t.userId; },
    async resetPasswordWithToken(h, passwordHash) {
      const t = repo._consume(h, 'PASSWORD_RESET'); if (!t) return null;
      await repo.updateUser(t.userId, { passwordHash }); await repo.deleteUserSessions(t.userId);
      s.tokens.filter((x) => x.userId === t.userId && x.type === 'PASSWORD_RESET' && !x.usedAt).forEach((x) => { x.usedAt = new Date(); });
      return t.userId;
    },
  };
  return repo;
}
module.exports = { createInMemoryAuthRepo };
