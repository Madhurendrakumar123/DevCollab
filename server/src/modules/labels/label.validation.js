const { z } = require('zod');
const id = z.string().trim().min(1).max(64);
const fields = {
  name: z.string().trim().min(1).max(40),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Color must be a #RRGGBB hex value'),
};
module.exports = {
  // Pagination is opt-in: without page/limit the list stays a bare array (existing client contract).
  list: { query: z.object({
    q: z.string().trim().max(40).optional(),
    withCounts: z.enum(['true', 'false']).optional(),
    page: z.coerce.number().int().min(1).max(100000).optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
  }) },
  labelParams: { params: z.object({ labelId: id }).passthrough() }, // keep :orgId (mergeParams) in req.params
  create: { body: z.object({ name: fields.name, color: fields.color.optional() }) },
  update: { body: z.object(fields).partial().refine((o) => Object.keys(o).length > 0, { message: 'At least one field is required', path: ['body'] }) },
};
