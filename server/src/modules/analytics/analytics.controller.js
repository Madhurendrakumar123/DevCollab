const service = require('./analytics.service');
const asyncHandler = require('../../shared/utils/asyncHandler');
const AppError = require('../../shared/errors/AppError');
module.exports = {
  dashboard: asyncHandler(async (req, res) => res.json(await service.dashboard(req.org.id))),
  project: asyncHandler(async (req, res) => {
    const data = await service.project(req.org.id, req.params.projectId);
    if (!data) throw AppError.notFound('Project not found');
    res.json(data);
  }),
};
