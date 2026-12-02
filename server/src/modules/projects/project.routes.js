const router = require('express').Router({ mergeParams: true });
const c = require('./project.controller');
const v = require('./project.validation');
const validate = require('../../middleware/validateRequest');
const authorizeOrg = require('../../middleware/authorizeOrganization');
const authorizeProject = require('../../middleware/authorizeProject');
const AppError = require('../../shared/errors/AppError');
const { MIN_ROLE, isWritable } = require('../../policies/project.policy');

// Role check runs first (403 before 400), then params, then the org-scoped project lookup (404 for foreign ids).
const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);
const readOnlyWhenArchived = (req, res, next) => (SAFE.has(req.method) || isWritable(req.project) ? next() : next(AppError.conflict('Project is archived and read-only')));

router.get('/', authorizeOrg(MIN_ROLE.view), validate(v.list), c.list);
router.post('/', authorizeOrg(MIN_ROLE.create), validate(v.create), c.create);
router.get('/:projectId', authorizeOrg(MIN_ROLE.view), validate(v.projectParams), authorizeProject, c.get);
router.patch('/:projectId', authorizeOrg(MIN_ROLE.update), validate(v.projectParams), authorizeProject, validate(v.update), c.update);
router.post('/:projectId/archive', authorizeOrg(MIN_ROLE.archive), validate(v.projectParams), authorizeProject, c.archive);
router.post('/:projectId/restore', authorizeOrg(MIN_ROLE.archive), validate(v.projectParams), authorizeProject, c.restore);
router.delete('/:projectId', authorizeOrg(MIN_ROLE.delete), validate(v.projectParams), authorizeProject, c.remove);
router.get('/:projectId/members', authorizeOrg(MIN_ROLE.viewMembers), validate(v.projectParams), authorizeProject, c.members);
router.post('/:projectId/members', authorizeOrg(MIN_ROLE.manageMembers), validate(v.projectParams), authorizeProject, validate(v.addMember), c.addMember);
router.delete('/:projectId/members/:membershipId', authorizeOrg(MIN_ROLE.manageMembers), validate(v.memberParams), authorizeProject, c.removeMember);
// Issues live in the issues module; here we only make an archived project read-only for them.
router.use('/:projectId/issues', authorizeOrg(MIN_ROLE.view), authorizeProject, readOnlyWhenArchived, require('../issues/issue.routes').projectRouter);
module.exports = router;
