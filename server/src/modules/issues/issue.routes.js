const express = require('express');
const c = require('./issue.controller');
const v = require('./issue.validation');
const validate = require('../../middleware/validateRequest');
const authorizeOrg = require('../../middleware/authorizeOrganization');

// /api/organizations/:orgId/projects/:projectId/issues  (authorizeOrg + authorizeProject applied by parent)
const projectRouter = express.Router({ mergeParams: true });
projectRouter.get('/', validate(v.list), c.listForProject);
projectRouter.post('/', validate(v.create), c.create);

// /api/organizations/:orgId/issues
const orgRouter = express.Router({ mergeParams: true });
orgRouter.get('/', authorizeOrg('VIEWER'), validate(v.list), c.list);
orgRouter.get('/:issueId', authorizeOrg('VIEWER'), c.get);
orgRouter.patch('/:issueId', authorizeOrg('MEMBER'), validate(v.update), c.update);
orgRouter.delete('/:issueId', authorizeOrg('MEMBER'), c.remove);
orgRouter.use('/:issueId/comments', require('../comments/comment.routes'));

module.exports = { projectRouter, orgRouter };
