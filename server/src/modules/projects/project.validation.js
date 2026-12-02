const { z } = require('zod');
const id = z.string().trim().min(1).max(64);
const base = {
  name: z.string().trim().min(2).max(80),
  key: z.string().regex(/^[A-Z][A-Z0-9]{1,5}$/, 'Key must be 2-6 uppercase letters/digits'),
  description: z.string().max(2000).nullable().optional(),
  deadline: z.coerce.date().nullable().optional(),
};
const nonEmpty = (o) => Object.keys(o).length > 0;
const projectParams = z.object({ projectId: id }).passthrough(); // keep :orgId (mergeParams) in req.params
const memberParams = z.object({ projectId: id, membershipId: id }).passthrough();

module.exports = {
  // Pagination is opt-in: without page/limit the list stays a bare array (existing client contract).
  list: { query: z.object({
    status: z.enum(['ACTIVE', 'ARCHIVED']).optional(),
    q: z.string().trim().max(100).optional(),
    sort: z.enum(['name', 'createdAt', 'updatedAt', 'deadline']).optional(),
    order: z.enum(['asc', 'desc']).optional(),
    page: z.coerce.number().int().min(1).max(100000).optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
  }) },
  projectParams: { params: projectParams },
  memberParams: { params: memberParams },
  create: { body: z.object(base) },
  update: { body: z.object({ name: base.name, description: base.description, deadline: base.deadline, status: z.enum(['ACTIVE', 'ARCHIVED']) })
    .partial().refine(nonEmpty, { message: 'At least one field is required', path: ['body'] }) },
  addMember: { body: z.object({ membershipId: id }) },
};
