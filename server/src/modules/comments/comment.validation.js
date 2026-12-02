const { z } = require('zod');
module.exports = {
  body: z.object({ body: z.string().trim().min(1, 'Comment cannot be empty').max(10000) }),
  list: { query: z.object({ page: z.coerce.number().int().min(1).optional(), limit: z.coerce.number().int().min(1).max(200).optional() }).passthrough() },
};
