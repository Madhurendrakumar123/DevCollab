const router = require('express').Router();
const c = require('./organization.controller');
const validate = require('../../middleware/validateRequest');
const authorizeOrg = require('../../middleware/authorizeOrganization');

router.post('/', validate({ body: c.schema }), c.create);

// Tenant gate for EVERYTHING under /:orgId (including every nested router below): the caller must be a member.
// Per-route authorizeOrg(minRole) calls still apply the role requirement; they reuse this lookup within the request.
// This means a nested route that forgets its own authorizeOrg is still closed to non-members.
router.use('/:orgId', authorizeOrg('VIEWER'));

router.get('/:orgId', authorizeOrg('VIEWER'), c.get);
router.patch('/:orgId', authorizeOrg('ADMIN'), validate({ body: c.schema }), c.update);
router.delete('/:orgId', authorizeOrg('OWNER'), c.remove);

// Nested, tenant-scoped resources
router.use('/:orgId/members', require('../memberships/membership.routes'));
router.use('/:orgId/invitations', require('../invitations/invitation.routes'));
router.use('/:orgId/projects', require('../projects/project.routes'));
router.use('/:orgId/labels', require('../labels/label.routes'));
router.use('/:orgId/issues', require('../issues/issue.routes').orgRouter);
router.use('/:orgId/activity', require('../activity/activity.routes'));
router.use('/:orgId/analytics', require('../analytics/analytics.routes'));
router.use('/:orgId/github', require('../github/github.routes'));
module.exports = router;
