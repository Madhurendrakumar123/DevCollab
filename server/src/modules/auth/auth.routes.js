const router = require('express').Router();
const c = require('./auth.controller');
const v = require('./auth.validation');
const limit = require('./auth.rateLimit');
const verifyOrigin = require('./auth.csrf');
const validate = require('../../middleware/validateRequest');
const authenticate = require('../../middleware/authenticate');

// Credentials and tokens must never be cached by browsers or proxies.
router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
router.use(limit.global);

// ---- public ----
router.post('/register', limit.register, validate(v.register), c.register);
router.post('/login', limit.loginIp, limit.loginAccount, validate(v.login), c.login);
// Cookie-authenticated: origin-checked against CSRF.
router.post('/refresh', verifyOrigin, limit.refresh, c.refresh);
router.post('/logout', verifyOrigin, limit.refresh, c.logout);
router.post('/verify-email', limit.verifyEmail, validate(v.token), c.verifyEmail);
router.post('/forgot-password', limit.forgotIp, limit.forgotAccount, validate(v.forgot), c.forgotPassword);
router.post('/reset-password', limit.reset, validate(v.reset), c.resetPassword);

// ---- authenticated (access token); user id always comes from the token ----
router.post('/resend-verification', authenticate, limit.resend, c.resendVerification);
router.post('/change-password', authenticate, verifyOrigin, limit.changePassword, validate(v.changePassword), c.changePassword);
router.get('/sessions', authenticate, c.listSessions);
router.delete('/sessions/:id', authenticate, verifyOrigin, validate(v.sessionId), c.revokeSession);
router.post('/logout-all', authenticate, verifyOrigin, c.logoutAll);

module.exports = router;
