const asyncHandler = require('../../shared/utils/asyncHandler');
const AppError = require('../../shared/errors/AppError');

const COOKIE = 'refresh_token';
const COOKIE_PATH = '/api/auth';

function createAuthController(overrides = {}) {
  const service = overrides.service || require('./auth.service');
  const config = overrides.config || require('./auth.config');

  const baseOpts = () => ({
    httpOnly: true, secure: config.cookieSecure, sameSite: config.cookieSameSite, path: COOKIE_PATH,
    ...(config.cookieDomain ? { domain: config.cookieDomain } : {}),
  });
  const setCookie = (res, token) => res.cookie(COOKIE, token, { ...baseOpts(), maxAge: config.refreshTtlDays * 86_400_000 });
  // clearCookie only works when every attribute except expiry matches the original cookie.
  const clearCookie = (res) => res.clearCookie(COOKIE, baseOpts());
  const meta = (req) => ({ userAgent: req.headers['user-agent'], ip: req.ip });
  const readRefresh = (req) => {
    const fromBody = config.refreshInBody ? req.body?.refreshToken : undefined;
    const t = req.cookies?.[COOKIE] || fromBody;
    return typeof t === 'string' ? t : undefined;
  };
  // The refresh token goes to the browser only as an httpOnly cookie (never readable by page scripts).
  const respond = (res, status, s) => {
    setCookie(res, s.refreshToken);
    res.status(status).json({ accessToken: s.accessToken, user: s.user, ...(config.refreshInBody ? { refreshToken: s.refreshToken } : {}) });
  };

  return {
    register: asyncHandler(async (req, res) => respond(res, 201, await service.register(req.body, meta(req)))),
    login: asyncHandler(async (req, res) => respond(res, 200, await service.login(req.body, meta(req)))),
    refresh: asyncHandler(async (req, res) => {
      try {
        respond(res, 200, await service.refresh(readRefresh(req), meta(req)));
      } catch (err) {
        if (err instanceof AppError && err.status === 401) clearCookie(res); // stop the browser resending a dead token
        throw err;
      }
    }),
    logout: asyncHandler(async (req, res) => {
      await service.logout(readRefresh(req));
      clearCookie(res);
      res.status(204).end();
    }),
    verifyEmail: asyncHandler(async (req, res) => { await service.verifyEmail(req.body.token); res.json({ ok: true }); }),
    resendVerification: asyncHandler(async (req, res) => res.json({ ok: true, ...(await service.resendVerification(req.user.id)) })),
    forgotPassword: asyncHandler(async (req, res) => { await service.forgotPassword(req.body.email); res.json({ ok: true }); }),
    resetPassword: asyncHandler(async (req, res) => { await service.resetPassword(req.body); clearCookie(res); res.json({ ok: true }); }),
    changePassword: asyncHandler(async (req, res) => {
      const r = await service.changePassword(req.user.id, req.body, readRefresh(req));
      if (!r.keptCurrentSession) clearCookie(res);
      res.json({ ok: true, ...r });
    }),
    listSessions: asyncHandler(async (req, res) => res.json({ sessions: await service.listSessions(req.user.id, readRefresh(req)) })),
    revokeSession: asyncHandler(async (req, res) => {
      const r = await service.revokeSession(req.user.id, req.params.id, readRefresh(req));
      if (r.revokedCurrent) clearCookie(res);
      res.status(204).end();
    }),
    logoutAll: asyncHandler(async (req, res) => { const r = await service.revokeAllSessions(req.user.id); clearCookie(res); res.json({ ok: true, ...r }); }),
  };
}

module.exports = createAuthController();
module.exports.createAuthController = createAuthController;
module.exports.COOKIE = COOKIE;
