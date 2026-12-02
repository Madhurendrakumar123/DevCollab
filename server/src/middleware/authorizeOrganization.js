const prisma = require('../infrastructure/database/prisma');
const AppError = require('../shared/errors/AppError');
const { RANK, atLeast } = require('../shared/constants/roles');

// Tenant boundary: resolves :orgId from the URL, verifies the caller's membership,
// and exposes req.membership / req.org. Everything downstream must scope queries by req.org.id.
// The organization id is NEVER taken from the body or query string, and a client-supplied id is only
// trusted once a membership row for (req.user, orgId) has been found.
module.exports = (minRole = 'VIEWER') => {
  // Fail at boot (not silently at request time) if a route is wired with a typo'd role.
  if (!Object.prototype.hasOwnProperty.call(RANK, minRole)) throw new Error(`authorizeOrganization: unknown role "${minRole}"`);

  return async (req, res, next) => {
    try {
      if (!req.user?.id) throw AppError.unauthorized('Missing access token'); // authenticate must run first
      const orgId = req.params.orgId;
      // 404 (not 403) so non-members can't probe for org existence.
      if (typeof orgId !== 'string' || !orgId || orgId.length > 64) throw AppError.notFound('Organization not found');

      let membership = req.membership;
      // Reuse a lookup made earlier in THIS request (mount-level gate + per-route role check).
      // Only valid if it is for this exact user and org; otherwise hit the database.
      if (!(membership && membership.userId === req.user.id && membership.organizationId === orgId && membership.organization)) {
        membership = await prisma.membership.findUnique({
          where: { userId_organizationId: { userId: req.user.id, organizationId: orgId } },
          include: { organization: true },
        });
      }
      if (!membership) throw AppError.notFound('Organization not found');
      if (!atLeast(membership.role, minRole)) throw AppError.forbidden('Insufficient role');
      req.membership = membership;
      req.org = membership.organization;
      next();
    } catch (e) { next(e); }
  };
};
