const service = require('./user.service');
const { updateProfile } = require('./user.validation');
const asyncHandler = require('../../shared/utils/asyncHandler');
// The user id always comes from the verified access token (req.user), never from the request.
module.exports = {
  schema: updateProfile,
  me: asyncHandler(async (req, res) => res.json(await service.me(req.user.id))),
  update: asyncHandler(async (req, res) => res.json(await service.update(req.user.id, req.body))),
};
