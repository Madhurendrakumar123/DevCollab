const service = require('./notification.service');
const asyncHandler = require('../../shared/utils/asyncHandler');
const { parsePagination } = require('../../shared/utils/pagination');
// Every handler works on req.user.id only: there is no way to address another user's notifications.
module.exports = {
  list: asyncHandler(async (req, res) => {
    const { page, limit, skip, take } = parsePagination(req.query);
    const { items, total } = await service.list(req.user.id, { skip, take, unread: req.query.unread === true || req.query.unread === 'true' });
    res.json({ items, total, page, limit, unread: await service.unreadCount(req.user.id) });
  }),
  unreadCount: asyncHandler(async (req, res) => res.json({ unread: await service.unreadCount(req.user.id) })),
  markRead: asyncHandler(async (req, res) => { await service.markRead(req.user.id, req.params.id); res.json({ ok: true }); }),
  markUnread: asyncHandler(async (req, res) => { await service.markUnread(req.user.id, req.params.id); res.json({ ok: true }); }),
  markAllRead: asyncHandler(async (req, res) => { const r = await service.markAllRead(req.user.id); res.json({ ok: true, ...r }); }),
  remove: asyncHandler(async (req, res) => { await service.remove(req.user.id, req.params.id); res.status(204).end(); }),
  getPreferences: asyncHandler(async (req, res) => res.json({ preferences: await service.getPreferences(req.user.id) })),
  updatePreferences: asyncHandler(async (req, res) => res.json({ preferences: await service.updatePreferences(req.user.id, req.body.preferences) })),
};
