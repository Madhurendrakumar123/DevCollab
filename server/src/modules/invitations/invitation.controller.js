const { z } = require('zod');
const service = require('./invitation.service');
const asyncHandler = require('../../shared/utils/asyncHandler');
module.exports = {
  inviteSchema: z.object({ email: z.string().trim().max(254).email().toLowerCase(), role: z.enum(['ADMIN', 'MEMBER', 'VIEWER']).default('MEMBER') }),
  acceptSchema: z.object({ token: z.string().min(10).max(200) }),
  list: asyncHandler(async (req, res) => res.json(await service.list(req.org.id))),
  invite: asyncHandler(async (req, res) => res.status(201).json(await service.invite({ userId: req.user.id }, req.org, req.body))),
  revoke: asyncHandler(async (req, res) => { await service.revoke({ userId: req.user.id }, req.org.id, req.params.invitationId); res.status(204).end(); }),
  accept: asyncHandler(async (req, res) => res.json(await service.accept(req.user, req.body.token))),
};
