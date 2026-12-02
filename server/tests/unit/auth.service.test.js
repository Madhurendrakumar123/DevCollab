jest.mock('@prisma/client', () => ({ PrismaClient: class {} })); // never reached: the repository is injected
const { createAuthService } = require('../../src/modules/auth/auth.service');
const { createInMemoryAuthRepo } = require('../fixtures/inMemoryAuthRepo');
const { hashToken } = require('../../src/shared/utils/tokens');

const SECRET = 'unit-test-secret-unit-test-secret-1234';
const PW = 'Correct-Horse-9';
let repo; let clock; let mails; let svc;
const config = () => ({ jwtAccessSecret: SECRET, jwtAccessTtl: '15m', refreshTtlDays: 30, bcryptRounds: 4, primaryClientUrl: 'http://app.test', reuseGraceMs: 10_000 });
const tokenFromMail = (i) => mails[i].text.split('token=')[1];
const reg = (over = {}) => svc.register({ email: 'ann@example.com', name: 'Ann', password: PW, ...over }, { userAgent: 'jest', ip: '1.2.3.4' });
const rejects = async (p, status, msg) => {
  try { await p; } catch (e) { expect(e.status).toBe(status); if (msg) expect(e.message).toMatch(msg); return; }
  throw new Error('expected rejection');
};

beforeEach(() => {
  repo = createInMemoryAuthRepo(); clock = Date.now(); mails = [];
  svc = createAuthService({ repo, config: config(), now: () => clock, logger: { error() {}, warn() {} }, sendEmail: async (m) => { mails.push(m); } });
});

describe('registration & login', () => {
  test('register stores a bcrypt hash, never the raw password, and emails a verification link', async () => {
    const s = await reg();
    expect(s.user.email).toBe('ann@example.com');
    expect(s.user).not.toHaveProperty('passwordHash');
    const stored = repo.__state.users[0];
    expect(stored.passwordHash).not.toBe(PW);
    expect(stored.passwordHash).toMatch(/^\$2/);
    expect(mails).toHaveLength(1);
    expect(mails[0].text).toContain('http://app.test/verify-email?token=');
  });
  test('register rejects duplicates and weak passwords', async () => {
    await reg();
    await rejects(reg(), 409);
    await rejects(reg({ email: 'b@example.com', password: 'password123' }), 400, /common/);
    await rejects(reg({ email: 'ann2@example.com', password: 'ann2-is-me!' }), 400, /email/);
  });
  test('register still succeeds when the email queue is down', async () => {
    svc = createAuthService({ repo, config: config(), logger: { error() {}, warn() {} }, sendEmail: async () => { throw new Error('smtp down'); } });
    expect((await reg()).accessToken).toBeTruthy();
  });
  test('login succeeds; wrong password and unknown email give the same 401', async () => {
    await reg();
    expect((await svc.login({ email: 'ann@example.com', password: PW }, {})).accessToken).toBeTruthy();
    await rejects(svc.login({ email: 'ann@example.com', password: 'nope-nope-1' }, {}), 401, /Invalid email or password/);
    await rejects(svc.login({ email: 'ghost@example.com', password: PW }, {}), 401, /Invalid email or password/);
  });
  test('only a hash of the refresh token is persisted', async () => {
    const s = await reg();
    const row = repo.__state.sessions[0];
    expect(row.refreshTokenHash).toBe(hashToken(s.refreshToken));
    expect(JSON.stringify(row)).not.toContain(s.refreshToken);
  });
  test('access token carries subject, session id, and expiry', async () => {
    const s = await reg();
    const p = require('jsonwebtoken').verify(s.accessToken, SECRET);
    expect(p.sub).toBe(s.user.id);
    expect(p.sid).toBe(repo.__state.sessions[0].id);
    expect(p.exp).toBeGreaterThan(p.iat);
  });
});

describe('refresh-token rotation', () => {
  test('rotates: new token works, old token is consumed', async () => {
    const s1 = await reg();
    const s2 = await svc.refresh(s1.refreshToken, {});
    expect(s2.refreshToken).not.toBe(s1.refreshToken);
    expect(repo.__state.sessions.filter((x) => !x.revokedAt)).toHaveLength(1);
  });
  test('missing, garbage and expired tokens are rejected', async () => {
    await rejects(svc.refresh(undefined, {}), 401);
    await rejects(svc.refresh('x'.repeat(96), {}), 401);
    const s = await reg();
    clock += 31 * 86_400_000;
    await rejects(svc.refresh(s.refreshToken, {}), 401, /expired/);
  });
  test('reuse after the grace window revokes every live session of that user', async () => {
    const s1 = await reg();
    const other = await svc.login({ email: 'ann@example.com', password: PW }, {}); // second device
    const s2 = await svc.refresh(s1.refreshToken, {});
    clock += 60_000;
    await rejects(svc.refresh(s1.refreshToken, {}), 401, /reuse/);
    expect(repo.__state.sessions.filter((x) => !x.revokedAt)).toHaveLength(0);
    await rejects(svc.refresh(s2.refreshToken, {}), 401); // attacker's and victim's newest tokens are dead
    await rejects(svc.refresh(other.refreshToken, {}), 401);
  });
  test('reuse inside the grace window (two tabs) is refused but does not log everyone out', async () => {
    const s1 = await reg();
    const s2 = await svc.refresh(s1.refreshToken, {});
    clock += 2_000;
    await rejects(svc.refresh(s1.refreshToken, {}), 401, /already used/);
    expect((await svc.refresh(s2.refreshToken, {})).accessToken).toBeTruthy();
  });
  test('concurrent refreshes: exactly one wins', async () => {
    const s = await reg();
    const r = await Promise.allSettled([svc.refresh(s.refreshToken, {}), svc.refresh(s.refreshToken, {})]);
    expect(r.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
  });
  test('reuse of a token from another user\'s data cannot touch other users', async () => {
    const a = await reg();
    const b = await reg({ email: 'bob@example.com', name: 'Bob' });
    await svc.refresh(a.refreshToken, {}); clock += 60_000;
    await rejects(svc.refresh(a.refreshToken, {}), 401);
    expect((await svc.refresh(b.refreshToken, {})).user.email).toBe('bob@example.com');
  });
});

describe('logout and session management', () => {
  test('logout invalidates the refresh token; unknown token is a no-op', async () => {
    const s = await reg();
    await svc.logout(s.refreshToken);
    await svc.logout('whatever');
    await svc.logout(undefined);
    await rejects(svc.refresh(s.refreshToken, {}), 401);
  });
  test('logging out one device does not affect others', async () => {
    const a = await reg();
    const b = await svc.login({ email: 'ann@example.com', password: PW }, {});
    await svc.logout(a.refreshToken);
    expect((await svc.refresh(b.refreshToken, {})).accessToken).toBeTruthy();
  });
  test('list marks the current session; revoke is limited to the owner', async () => {
    const a = await reg();
    const b = await svc.login({ email: 'ann@example.com', password: PW }, {});
    const evil = await reg({ email: 'eve@example.com', name: 'Eve' });
    const list = await svc.listSessions(a.user.id, a.refreshToken);
    expect(list).toHaveLength(2);
    expect(list.filter((x) => x.current)).toHaveLength(1);
    expect(JSON.stringify(list)).not.toMatch(/refreshTokenHash/);
    const theirs = list.find((x) => !x.current).id;
    await rejects(svc.revokeSession(evil.user.id, theirs, evil.refreshToken), 404);
    expect((await svc.revokeSession(a.user.id, theirs, a.refreshToken)).revokedCurrent).toBe(false);
    await rejects(svc.refresh(b.refreshToken, {}), 401);
  });
  test('logout-all ends every session', async () => {
    const a = await reg(); await svc.login({ email: 'ann@example.com', password: PW }, {});
    expect((await svc.revokeAllSessions(a.user.id)).revoked).toBe(2);
    await rejects(svc.refresh(a.refreshToken, {}), 401);
  });
  test('purgeExpired removes only expired sessions', async () => {
    await reg(); clock += 31 * 86_400_000; await reg({ email: 'new@example.com', name: 'New' });
    expect((await svc.purgeExpired()).sessions).toBe(1);
    expect(repo.__state.sessions).toHaveLength(1);
  });
});

describe('email verification', () => {
  test('token verifies once; reuse, junk and expired tokens fail', async () => {
    const s = await reg();
    const t = tokenFromMail(0);
    await svc.verifyEmail(t);
    expect(repo.__state.users[0].emailVerified).toBe(true);
    await rejects(svc.verifyEmail(t), 400);
    await rejects(svc.verifyEmail('a'.repeat(64)), 400);
    await svc.resendVerification(s.user.id); // already verified -> no mail
    expect(mails).toHaveLength(1);
  });
  test('expired token is rejected', async () => {
    await reg(); const t = tokenFromMail(0);
    repo.__state.tokens[0].expiresAt = new Date(Date.now() - 1000);
    await rejects(svc.verifyEmail(t), 400);
  });
  test('resend invalidates the previous link', async () => {
    const s = await reg(); const old = tokenFromMail(0);
    expect((await svc.resendVerification(s.user.id)).alreadyVerified).toBe(false);
    await rejects(svc.verifyEmail(old), 400);
    await svc.verifyEmail(tokenFromMail(1));
  });
  test('tokens are stored hashed', async () => {
    await reg();
    expect(repo.__state.tokens[0].tokenHash).toBe(hashToken(tokenFromMail(0)));
    expect(JSON.stringify(repo.__state.tokens)).not.toContain(tokenFromMail(0));
  });
});

describe('forgot / reset password', () => {
  test('unknown email: silent, no mail. Known email: one mail', async () => {
    await reg(); mails.length = 0;
    await svc.forgotPassword('ghost@example.com');
    expect(mails).toHaveLength(0);
    await svc.forgotPassword('ann@example.com');
    expect(mails).toHaveLength(1);
    expect(mails[0].text).toContain('/reset-password?token=');
  });
  test('forgot-password does not fail or leak when mail delivery fails', async () => {
    await reg();
    svc = createAuthService({ repo, config: config(), logger: { error() {}, warn() {} }, sendEmail: async () => { throw new Error('down'); } });
    await svc.forgotPassword('ann@example.com');
  });
  test('reset sets the new password, kills all sessions, and the token is single-use', async () => {
    const s = await reg(); mails.length = 0;
    await svc.forgotPassword('ann@example.com');
    const t = tokenFromMail(0);
    await svc.resetPassword({ token: t, password: 'Brand-New-Pass-7' });
    await rejects(svc.refresh(s.refreshToken, {}), 401);
    await rejects(svc.login({ email: 'ann@example.com', password: PW }, {}), 401);
    expect((await svc.login({ email: 'ann@example.com', password: 'Brand-New-Pass-7' }, {})).accessToken).toBeTruthy();
    await rejects(svc.resetPassword({ token: t, password: 'Another-Pass-88' }), 400);
  });
  test('a newer reset link invalidates the older one; email-verify token cannot reset a password', async () => {
    await reg(); mails.length = 0;
    await svc.forgotPassword('ann@example.com'); await svc.forgotPassword('ann@example.com');
    await rejects(svc.resetPassword({ token: tokenFromMail(0), password: 'Brand-New-Pass-7' }), 400);
    await svc.resetPassword({ token: tokenFromMail(1), password: 'Brand-New-Pass-7' });
  });
  test('verification token is rejected by reset endpoint', async () => {
    await reg();
    await rejects(svc.resetPassword({ token: tokenFromMail(0), password: 'Brand-New-Pass-7' }), 400);
  });
  test('expired reset token is rejected', async () => {
    await reg(); mails.length = 0; await svc.forgotPassword('ann@example.com');
    clock += 2 * 3_600_000;
    repo.__state.tokens.find((t) => t.type === 'PASSWORD_RESET').expiresAt = new Date(Date.now() - 1);
    await rejects(svc.resetPassword({ token: tokenFromMail(0), password: 'Brand-New-Pass-7' }), 400);
  });
});

describe('change password', () => {
  test('requires the current password, keeps this session, signs out the others', async () => {
    const a = await reg(); const b = await svc.login({ email: 'ann@example.com', password: PW }, {});
    await rejects(svc.changePassword(a.user.id, { currentPassword: 'wrong-wrong-1', newPassword: 'Brand-New-Pass-7' }, a.refreshToken), 400, /incorrect/);
    await rejects(svc.changePassword(a.user.id, { currentPassword: PW, newPassword: PW }, a.refreshToken), 400, /differ/);
    expect((await svc.changePassword(a.user.id, { currentPassword: PW, newPassword: 'Brand-New-Pass-7' }, a.refreshToken)).keptCurrentSession).toBe(true);
    expect((await svc.refresh(a.refreshToken, {})).accessToken).toBeTruthy();
    await rejects(svc.refresh(b.refreshToken, {}), 401);
    expect((await svc.login({ email: 'ann@example.com', password: 'Brand-New-Pass-7' }, {})).accessToken).toBeTruthy();
  });
  test('a revoked-by-password-change device is NOT treated as token theft', async () => {
    const a = await reg(); const b = await svc.login({ email: 'ann@example.com', password: PW }, {});
    await svc.changePassword(a.user.id, { currentPassword: PW, newPassword: 'Brand-New-Pass-7' }, a.refreshToken);
    clock += 60_000;
    await rejects(svc.refresh(b.refreshToken, {}), 401); // plain invalid, no cascade
    expect((await svc.refresh(a.refreshToken, {})).accessToken).toBeTruthy(); // kept session survives
  });
});
