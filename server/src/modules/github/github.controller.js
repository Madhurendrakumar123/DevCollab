const { z } = require('zod');
const service = require('./github.service');
const asyncHandler = require('../../shared/utils/asyncHandler');
const { parsePagination } = require('../../shared/utils/pagination');

module.exports = {
  repoSchema: z.object({ projectId: z.string().min(1).max(64).nullable() }),
  // passthrough keeps :orgId (set by the tenant middleware's route params) intact
  repoParams: z.object({ repoId: z.string().min(1).max(64) }).passthrough(),
  installationParams: z.object({ installationId: z.string().min(1).max(64) }).passthrough(),
  prQuery: z.object({ state: z.enum(['OPEN', 'CLOSED', 'MERGED']).optional(), page: z.coerce.number().optional(), limit: z.coerce.number().optional() }),
  status: asyncHandler(async (req, res) => res.json(await service.status(req.org.id))),
  install: asyncHandler(async (req, res) => res.json(service.install(req.org.id, req.user.id))),
  sync: asyncHandler(async (req, res) => res.json(await service.syncAll(req.org.id))),
  repositories: asyncHandler(async (req, res) => res.json(await service.listRepositories(req.org.id))),
  updateRepository: asyncHandler(async (req, res) => res.json(await service.updateRepository(req.org.id, req.params.repoId, req.body, req.user.id))),
  pullRequests: asyncHandler(async (req, res) => {
    const { page, skip, take } = parsePagination(req.query);
    res.json(await service.listPullRequests(req.org.id, { state: req.query.state, page, skip, take }));
  }),
  disconnect: asyncHandler(async (req, res) => { await service.disconnect(req.org.id, req.params.installationId, req.user.id); res.status(204).end(); }),
  // Public (browser redirect from GitHub). Mounted outside `authenticate` in routes/index.js.
  callback: asyncHandler(async (req, res) => res.redirect(await service.handleCallback(req.query))),
};
