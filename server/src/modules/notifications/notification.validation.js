const { z } = require('zod');
const { TYPE_LIST } = require('./notification.types');

const bool = z.enum(['true', 'false']).transform((v) => v === 'true');

module.exports = {
  list: { query: z.object({ page: z.coerce.number().int().min(1).optional(), limit: z.coerce.number().int().min(1).max(100).optional(), unread: bool.optional() }).passthrough() },
  id: { params: z.object({ id: z.string().min(1).max(64) }) },
  // PUT /notifications/preferences  { preferences: [{ type, inApp?, email? }] }
  preferences: {
    body: z.object({
      preferences: z.array(z.object({ type: z.enum(TYPE_LIST), inApp: z.boolean().optional(), email: z.boolean().optional() })
        .refine((p) => p.inApp !== undefined || p.email !== undefined, { message: 'Provide inApp and/or email' }))
        .min(1).max(TYPE_LIST.length)
        .refine((a) => new Set(a.map((p) => p.type)).size === a.length, { message: 'Duplicate type' }),
    }),
  },
};
