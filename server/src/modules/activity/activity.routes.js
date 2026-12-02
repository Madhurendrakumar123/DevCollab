const router = require('express').Router({ mergeParams: true });
const authorizeOrg = require('../../middleware/authorizeOrganization');
const validate = require('../../middleware/validateRequest');
const asyncHandler = require('../../shared/utils/asyncHandler');
const { parsePagination } = require('../../shared/utils/pagination');
const service = require('./activity.service');
const v = require('./activity.validation');
// Returns a plain array (the web client depends on that shape), newest first.
router.get('/', authorizeOrg('VIEWER'), validate(v.list), asyncHandler(async (req, res) => {
  const { skip, take } = parsePagination(req.query);
  const { entityType, entityId, actorId, action } = req.query;
  res.json(await service.list(req.org.id, { entityType, entityId, actorId, action, skip, take }));
}));
module.exports = router;
