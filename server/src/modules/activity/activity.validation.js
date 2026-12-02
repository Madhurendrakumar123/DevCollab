const { z } = require('zod');
const id = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, 'Invalid id');
const token = z.string().trim().min(1).max(40).regex(/^[A-Za-z_]+$/);
module.exports = {
  list: { query: z.object({
    entityType: token.transform((s) => s.toUpperCase()).optional(), entityId: id.optional(), actorId: id.optional(),
    action: token.transform((s) => s.toUpperCase()).optional(),
    page: z.coerce.number().int().min(1).max(100000).optional(), limit: z.coerce.number().int().min(1).max(100).optional(),
  }) },
};
