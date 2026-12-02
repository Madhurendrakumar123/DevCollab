const { z } = require('zod');

// z.string().url() accepts javascript:/data: URLs, so restrict the scheme explicitly.
const avatarUrl = z.preprocess(
  (v) => (v === '' ? null : v),
  z.string().trim().max(2048).url().refine((u) => /^https:\/\//i.test(u), 'avatarUrl must be an https URL').nullable(),
);

// Unknown keys (email, passwordHash, emailVerified, id...) are stripped by zod and the service whitelists again.
const updateProfile = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  avatarUrl: avatarUrl.optional(),
}).refine((b) => b.name !== undefined || b.avatarUrl !== undefined, { message: 'Provide at least one field to update' });

module.exports = { updateProfile };
