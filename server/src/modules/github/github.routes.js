const router = require('express').Router({ mergeParams: true });
const c = require('./github.controller');
const validate = require('../../middleware/validateRequest');
const authorizeOrg = require('../../middleware/authorizeOrganization');
// /api/organizations/:orgId/github/...
router.get('/status', authorizeOrg('VIEWER'), c.status);
router.post('/install', authorizeOrg('ADMIN'), c.install);
router.post('/sync', authorizeOrg('ADMIN'), c.sync);
router.get('/repositories', authorizeOrg('VIEWER'), c.repositories);
router.patch('/repositories/:repoId', authorizeOrg('ADMIN'), validate({ params: c.repoParams, body: c.repoSchema }), c.updateRepository);
router.get('/pull-requests', authorizeOrg('VIEWER'), validate({ query: c.prQuery }), c.pullRequests);
router.delete('/installations/:installationId', authorizeOrg('ADMIN'), validate({ params: c.installationParams }), c.disconnect);
module.exports = router;
