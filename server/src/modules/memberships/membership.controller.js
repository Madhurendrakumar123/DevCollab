const { z } = require('zod');
const service = require('./membership.service');
const asyncHandler = require('../../shared/utils/asyncHandler');
module.exports = {
  roleSchema: z.object({ role: z.enum(['OWNER', 'ADMIN', 'MEMBER', 'VIEWER']) }),
  list: asyncHandler(async (req, res) => res.json(await service.list(req.org.id))),
  changeRole: asyncHandler(async (req, res) =>
    res.json(await service.changeRole({ userId: req.user.id }, req.org.id, req.params.membershipId, req.body.role))),
  remove: asyncHandler(async (req, res) => {
    await service.remove({ userId: req.user.id }, req.org.id, req.params.membershipId);
    res.status(204).end();
  }),
};
