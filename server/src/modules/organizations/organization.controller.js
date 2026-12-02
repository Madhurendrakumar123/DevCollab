const { z } = require('zod');
const service = require('./organization.service');
const asyncHandler = require('../../shared/utils/asyncHandler');
const AppError = require('../../shared/errors/AppError');
const policy = require('../../policies/organization.policy');
module.exports = {
  schema: z.object({ name: z.string().trim().min(2).max(80) }),
  create: asyncHandler(async (req, res) => res.status(201).json(await service.create(req.user.id, req.body.name))),
  // Also serves as the server-side check for "switching" organizations: 404 unless the caller is a member.
  get: (req, res) => res.json({ ...req.org, role: req.membership.role, membershipId: req.membership.id }),
  update: asyncHandler(async (req, res) => {
    if (!policy.canManageSettings(req.membership.role)) throw AppError.forbidden();
    res.json(await service.update(req.org.id, req.body));
  }),
  remove: asyncHandler(async (req, res) => {
    if (!policy.canDelete(req.membership.role)) throw AppError.forbidden('Only the owner can delete an organization');
    await service.remove(req.org.id);
    res.status(204).end();
  }),
};
