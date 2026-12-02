const router = require('express').Router();
const authenticate = require('../middleware/authenticate');
const { apiLimiter } = require('../middleware/rateLimiter');

router.get('/health', (req, res) => res.json({ status: 'ok', time: new Date().toISOString() }));
router.use('/auth', require('../modules/auth/auth.routes'));
// GitHub redirects the browser here after an install; it carries a signed state instead of a bearer token.
router.get('/github/callback', apiLimiter, require('../modules/github/github.controller').callback);

// Everything below requires a valid access token.
router.use(apiLimiter, authenticate);
router.use('/users', require('../modules/users/user.routes'));
router.use('/notifications', require('../modules/notifications/notification.routes'));
router.use('/invitations', require('../modules/invitations/invitation.routes').acceptRouter);
router.use('/organizations', require('../modules/organizations/organization.routes'));
module.exports = router;
