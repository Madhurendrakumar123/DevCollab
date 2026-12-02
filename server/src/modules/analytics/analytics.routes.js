const router = require('express').Router({ mergeParams: true });
const authorizeOrg = require('../../middleware/authorizeOrganization');
const c = require('./analytics.controller');
router.get('/', authorizeOrg('VIEWER'), c.dashboard);
// Project analytics. Mounted here (not in projects/) so the projects module stays untouched.
router.get('/projects/:projectId', authorizeOrg('VIEWER'), c.project);
module.exports = router;
