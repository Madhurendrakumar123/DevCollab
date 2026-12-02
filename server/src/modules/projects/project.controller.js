const service = require('./project.service');
const asyncHandler = require('../../shared/utils/asyncHandler');
const { parsePagination } = require('../../shared/utils/pagination');
module.exports = {
  // No page/limit -> bare array (what the client expects today); with either -> { items, total, page, limit }.
  list: asyncHandler(async (req, res) => {
    const paged = req.query.page !== undefined || req.query.limit !== undefined;
    const pg = paged ? parsePagination(req.query, { defaultLimit: 20, maxLimit: 100 }) : null;
    const { items, total } = await service.list(req.org.id, req.query, pg);
    res.json(paged ? { items, total, page: pg.page, limit: pg.limit } : items);
  }),
  create: asyncHandler(async (req, res) => res.status(201).json(await service.create(req.org, req.user.id, req.body))),
  get: asyncHandler(async (req, res) => res.json(await service.get(req.org.id, req.project.id))),
  update: asyncHandler(async (req, res) => res.json(await service.update(req.org, req.user.id, req.project, req.body))),
  archive: asyncHandler(async (req, res) => res.json(await service.archive(req.org, req.user.id, req.project))),
  restore: asyncHandler(async (req, res) => res.json(await service.restore(req.org, req.user.id, req.project))),
  remove: asyncHandler(async (req, res) => { await service.remove(req.org, req.user.id, req.project); res.status(204).end(); }),
  members: asyncHandler(async (req, res) => res.json(await service.members(req.org.id, req.project.id))),
  addMember: asyncHandler(async (req, res) => res.status(201).json(await service.addMember(req.org, req.user.id, req.project, req.body.membershipId))),
  removeMember: asyncHandler(async (req, res) => { await service.removeMember(req.org, req.user.id, req.project, req.params.membershipId); res.status(204).end(); }),
};
