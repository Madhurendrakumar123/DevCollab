const service = require('./label.service');
const asyncHandler = require('../../shared/utils/asyncHandler');
const { parsePagination } = require('../../shared/utils/pagination');
module.exports = {
  // No page/limit -> bare array (what the client expects today); with either -> { items, total, page, limit }.
  list: asyncHandler(async (req, res) => {
    const paged = req.query.page !== undefined || req.query.limit !== undefined;
    const pg = paged ? parsePagination(req.query, { defaultLimit: 50, maxLimit: 100 }) : null;
    const { items, total } = await service.list(req.org.id, req.query, pg);
    res.json(paged ? { items, total, page: pg.page, limit: pg.limit } : items);
  }),
  get: asyncHandler(async (req, res) => res.json(await service.get(req.org.id, req.params.labelId))),
  create: asyncHandler(async (req, res) => res.status(201).json(await service.create(req.org.id, req.body))),
  // `ok` is kept for the existing client contract; the updated label is returned as well.
  update: asyncHandler(async (req, res) => res.json({ ok: true, label: await service.update(req.org.id, req.params.labelId, req.body) })),
  remove: asyncHandler(async (req, res) => { await service.remove(req.org.id, req.params.labelId); res.status(204).end(); }),
};
