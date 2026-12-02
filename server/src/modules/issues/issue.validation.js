const { z } = require('zod');
const { POSITION_LIMIT } = require('./issue.workflow');
const { SORTABLE } = require('./issue.filters');

const status = z.enum(['TODO', 'IN_PROGRESS', 'IN_REVIEW', 'DONE']);
const priority = z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']);
const id = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, 'Invalid id');
const nullableId = z.preprocess((v) => (v === '' ? null : v), id.nullable()); // "" from a form means "unassigned"
const title = z.string().trim().min(1).max(200);

// "2026-12-31" or a full ISO datetime. Rejects numbers / free-form strings that z.coerce.date() would accept.
const dateString = z.string().refine((s) => /^\d{4}-\d{2}-\d{2}(T[\d:.]+(Z|[+-]\d{2}:?\d{2})?)?$/.test(s) && !Number.isNaN(Date.parse(s)), 'Invalid date');
const date = dateString.transform((s) => new Date(s)).refine((d) => d.getUTCFullYear() >= 2000 && d.getUTCFullYear() <= 2100, 'Date out of range');
const labelIds = z.array(id).max(20).transform((a) => [...new Set(a)]);
const position = z.number().finite().min(-POSITION_LIMIT).max(POSITION_LIMIT);
const bool = z.enum(['true', 'false']).transform((v) => v === 'true');

module.exports = {
  create: { body: z.object({
    title, description: z.string().max(20000).nullable().optional(),
    status: status.optional(), priority: priority.optional(), dueDate: date.nullable().optional(),
    assigneeId: nullableId.optional(), labelIds: labelIds.optional(),
  }) },
  update: { body: z.object({
    title, description: z.string().max(20000).nullable(), status, priority, dueDate: date.nullable(),
    assigneeId: nullableId, labelIds, position,
  }).partial().refine((o) => Object.keys(o).length > 0, 'At least one field is required') },
  list: { query: z.object({
    status: status.optional(), priority: priority.optional(), assigneeId: id.or(z.literal('unassigned')).optional(),
    reporterId: id.optional(), labelId: id.optional(), projectId: id.optional(),
    q: z.string().trim().max(100).optional(), overdue: bool.optional(),
    dueAfter: date.optional(), dueBefore: date.optional(),
    sort: z.enum(SORTABLE).optional(), order: z.enum(['asc', 'desc']).optional(),
    page: z.coerce.number().int().min(1).max(100000).optional(), limit: z.coerce.number().int().min(1).max(200).optional(),
  }) },
};
