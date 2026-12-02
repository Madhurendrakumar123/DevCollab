const router = require('express').Router({ mergeParams: true });
const c = require('./membership.controller');
const validate = require('../../middleware/validateRequest');
const authorizeOrg = require('../../middleware/authorizeOrganization');
router.get('/', authorizeOrg('VIEWER'), c.list);
router.patch('/:membershipId', authorizeOrg('ADMIN'), validate({ body: c.roleSchema }), c.changeRole);
// Any member may remove themselves; service enforces rank rules for removing others.
router.delete('/:membershipId', authorizeOrg('VIEWER'), c.remove);
module.exports = router;
