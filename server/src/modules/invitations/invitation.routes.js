const router = require('express').Router({ mergeParams: true });
const c = require('./invitation.controller');
const validate = require('../../middleware/validateRequest');
const authorizeOrg = require('../../middleware/authorizeOrganization');
router.get('/', authorizeOrg('ADMIN'), c.list);
router.post('/', authorizeOrg('ADMIN'), validate({ body: c.inviteSchema }), c.invite);
router.delete('/:invitationId', authorizeOrg('ADMIN'), c.revoke);
module.exports = router;
// Top-level route (no org membership yet): POST /api/invitations/accept
module.exports.acceptRouter = require('express').Router().post('/accept', validate({ body: c.acceptSchema }), c.accept);
