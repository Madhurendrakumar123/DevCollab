const prisma = require('../infrastructure/database/prisma');
const AppError = require('../shared/errors/AppError');
// Requires authorizeOrganization first. Loads :projectId scoped to the org.
module.exports = async (req, res, next) => {
  try {
    const project = await prisma.project.findFirst({ where: { id: req.params.projectId, organizationId: req.org.id } });
    if (!project) throw AppError.notFound('Project not found');
    req.project = project;
    next();
  } catch (e) { next(e); }
};
