const service = require('./comment.service');
const v = require('./comment.validation');
const asyncHandler = require('../../shared/utils/asyncHandler');
module.exports = {
  schema: v.body, // kept: comment.routes.js and any importer still use c.schema
  list: asyncHandler(async (req, res) => {
    // No page/limit => whole thread (previous behaviour, array response). With them => that slice.
    const { page, limit } = req.query;
    res.json(await service.list(req.org.id, req.params.issueId, limit ? { skip: ((page || 1) - 1) * limit, take: limit } : undefined));
  }),
  create: asyncHandler(async (req, res) => res.status(201).json(await service.create(req.org, req.user, req.params.issueId, req.body.body))),
  update: asyncHandler(async (req, res) => res.json(await service.update(req.user, req.org.id, req.params.issueId, req.params.commentId, req.body.body))),
  remove: asyncHandler(async (req, res) => { await service.remove(req.user, req.membership.role, req.org.id, req.params.issueId, req.params.commentId); res.status(204).end(); }),
};
