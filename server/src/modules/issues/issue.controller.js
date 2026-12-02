const service = require('./issue.service');
const asyncHandler = require('../../shared/utils/asyncHandler');
const { parsePagination } = require('../../shared/utils/pagination');
const AppError = require('../../shared/errors/AppError');
const policy = require('../../policies/issue.policy');

const listWith = (projectScoped) => asyncHandler(async (req, res) => {
  const pg = parsePagination(req.query, { defaultLimit: 50, maxLimit: 200 });
  const { items, total } = await service.list(req.org.id, req.query, pg, projectScoped ? req.project.id : undefined);
  res.json({ items, total, page: pg.page, limit: pg.limit });
});

module.exports = {
  list: listWith(false), listForProject: listWith(true),
  get: asyncHandler(async (req, res) => res.json(await service.get(req.org.id, req.params.issueId))),
  create: asyncHandler(async (req, res) => {
    if (!policy.canCreate(req.membership.role)) throw AppError.forbidden();
    res.status(201).json(await service.create(req.org, req.project, req.user.id, req.body));
  }),
  update: asyncHandler(async (req, res) => {
    if (!policy.canUpdate(req.membership.role)) throw AppError.forbidden();
    res.json(await service.update(req.org, req.user.id, req.params.issueId, req.body));
  }),
  remove: asyncHandler(async (req, res) => {
    await service.remove(req.org, { id: req.user.id, role: req.membership.role }, req.params.issueId);
    res.status(204).end();
  }),
};
