jest.mock('@prisma/client', () => ({ PrismaClient: class {} }));
const AppError = require('../../src/shared/errors/AppError');
const { createAuthController } = require('../../src/modules/auth/auth.controller');
const { createVerifyOrigin } = require('../../src/modules/auth/auth.csrf');

const cfg = (o = {}) => ({ cookieSecure: true, cookieSameSite: 'lax', cookieDomain: undefined, refreshTtlDays: 30, refreshInBody: false, ...o });
const mkRes = () => {
  const r = { cookies: [], cleared: [], body: undefined, code: undefined };
  r.cookie = (n, v, o) => { r.cookies.push({ n, v, o }); return r; };
  r.clearCookie = (n, o) => { r.cleared.push({ n, o }); return r; };
  r.status = (c) => { r.code = c; return r; };
  r.json = (b) => { r.body = b; return r; };
  r.end = () => r;
  return r;
};
const session = { accessToken: 'AT', refreshToken: 'RT', user: { id: 'u1', email: 'a@b.co' } };

describe('refresh cookie', () => {
  test('is httpOnly, Secure, SameSite, path-scoped; token is NOT in the body by default', async () => {
    const c = createAuthController({ config: cfg(), service: { login: async () => session } });
    const res = mkRes();
    await c.login({ body: {}, headers: {}, ip: '1.1.1.1' }, res, () => {});
    expect(res.cookies[0].n).toBe('refresh_token');
    expect(res.cookies[0].v).toBe('RT');
    expect(res.cookies[0].o).toMatchObject({ httpOnly: true, secure: true, sameSite: 'lax', path: '/api/auth', maxAge: 30 * 86_400_000 });
    expect(res.body).toEqual({ accessToken: 'AT', user: session.user });
    expect(JSON.stringify(res.body)).not.toContain('RT');
  });
  test('body exposure is opt-in and domain is applied when configured', async () => {
    const c = createAuthController({ config: cfg({ refreshInBody: true, cookieDomain: 'example.com' }), service: { login: async () => session } });
    const res = mkRes();
    await c.login({ body: {}, headers: {}, ip: '1' }, res, () => {});
    expect(res.body.refreshToken).toBe('RT');
    expect(res.cookies[0].o.domain).toBe('example.com');
  });
  test('refresh reads the cookie only (a body token is ignored unless opted in)', async () => {
    let seen; const c = createAuthController({ config: cfg(), service: { refresh: async (t) => { seen = t; return session; } } });
    await c.refresh({ cookies: { refresh_token: 'FROM_COOKIE' }, body: { refreshToken: 'FROM_BODY' }, headers: {} }, mkRes(), () => {});
    expect(seen).toBe('FROM_COOKIE');
    await c.refresh({ cookies: {}, body: { refreshToken: 'FROM_BODY' }, headers: {} }, mkRes(), () => {});
    expect(seen).toBeUndefined();
  });
  test('a failed refresh clears the cookie and propagates the 401', async () => {
    const c = createAuthController({ config: cfg(), service: { refresh: async () => { throw AppError.unauthorized('Invalid refresh token'); } } });
    const res = mkRes(); let err;
    await c.refresh({ cookies: { refresh_token: 'x' }, headers: {} }, res, (e) => { err = e; });
    expect(err.status).toBe(401);
    expect(res.cleared[0].o).toMatchObject({ httpOnly: true, secure: true, path: '/api/auth' });
  });
  test('logout always clears the cookie and answers 204', async () => {
    let got; const c = createAuthController({ config: cfg(), service: { logout: async (t) => { got = t; } } });
    const res = mkRes();
    await c.logout({ cookies: { refresh_token: 'RT' }, headers: {} }, res, () => {});
    expect(got).toBe('RT'); expect(res.code).toBe(204); expect(res.cleared).toHaveLength(1);
  });
  test('user id for protected actions comes from req.user, never the body', async () => {
    let used; const c = createAuthController({ config: cfg(), service: { changePassword: async (id) => { used = id; return { keptCurrentSession: true }; } } });
    await c.changePassword({ user: { id: 'token-user' }, body: { userId: 'attacker', currentPassword: 'a', newPassword: 'b' }, cookies: {}, headers: {} }, mkRes(), () => {});
    expect(used).toBe('token-user');
  });
});

describe('origin check (CSRF)', () => {
  const mw = createVerifyOrigin(() => ['https://app.example.com']);
  const req = (h) => ({ get: (k) => h[k.toLowerCase()] });
  const run1 = (h) => { let out = 'next'; mw(req(h), {}, (e) => { if (e) out = e.status; }); return out; };
  test('allows listed origin, same-host origin, and header-less non-browser clients', () => {
    expect(run1({ origin: 'https://app.example.com' })).toBe('next');
    expect(run1({ origin: 'http://localhost:5173', host: 'localhost:5173' })).toBe('next');
    expect(run1({})).toBe('next');
  });
  test('blocks foreign, malformed and "null" origins and cross-site fetches', () => {
    expect(run1({ origin: 'https://evil.example.net', host: 'api.example.com' })).toBe(403);
    expect(run1({ origin: 'null' })).toBe(403);
    expect(run1({ origin: 'https://app.example.com.evil.net' })).toBe(403);
    expect(run1({ 'sec-fetch-site': 'cross-site' })).toBe(403);
  });
});
