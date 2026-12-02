const prisma = require('../../infrastructure/database/prisma');
// `scope` = { organizationId, projectId? }. Every query carries organizationId (tenant isolation).
const issueWhere = ({ organizationId, projectId }, extra = {}) => ({ organizationId, ...(projectId && { projectId }), ...extra });
module.exports = {
  byStatus: (scope) => prisma.issue.groupBy({ by: ['status'], where: issueWhere(scope), _count: true }),
  openByPriority: (scope) => prisma.issue.groupBy({ by: ['priority'], where: issueWhere(scope, { status: { not: 'DONE' } }), _count: true }),
  workload: (scope) => prisma.issue.groupBy({ by: ['assigneeId'], where: issueWhere(scope, { assigneeId: { not: null }, status: { not: 'DONE' } }), _count: true }),
  users: (ids) => prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }),
  overdue: (scope, now) => prisma.issue.count({ where: issueWhere(scope, { status: { not: 'DONE' }, dueDate: { lt: now } }) }),
  dueSoon: (scope, now, until) => prisma.issue.count({ where: issueWhere(scope, { status: { not: 'DONE' }, dueDate: { gte: now, lte: until } }) }),
  unassigned: (scope) => prisma.issue.count({ where: issueWhere(scope, { assigneeId: null, status: { not: 'DONE' } }) }),
  createdSince: (scope, since) => prisma.issue.findMany({ where: issueWhere(scope, { createdAt: { gte: since } }), select: { createdAt: true } }),
  completedSince: (scope, since) => prisma.issue.findMany({ where: issueWhere(scope, { status: 'DONE', completedAt: { gte: since } }), select: { createdAt: true, completedAt: true } }),
  openPRs: ({ organizationId, projectId }) => prisma.pullRequest.count({
    where: { state: 'OPEN', repository: { organizationId }, ...(projectId && { issue: { projectId, organizationId } }) },
  }),
  projectCount: (organizationId) => prisma.project.count({ where: { organizationId, status: 'ACTIVE' } }),
  findProject: (organizationId, id) => prisma.project.findFirst({ where: { id, organizationId }, select: { id: true, key: true, name: true, status: true } }),
  projects: (organizationId) => prisma.project.findMany({ where: { organizationId }, select: { id: true, key: true, name: true, status: true }, orderBy: { createdAt: 'desc' } }),
  perProjectStatus: (organizationId) => prisma.issue.groupBy({ by: ['projectId', 'status'], where: { organizationId }, _count: true }),
  perProjectOverdue: (organizationId, now) => prisma.issue.groupBy({ by: ['projectId'], where: { organizationId, status: { not: 'DONE' }, dueDate: { lt: now } }, _count: true }),
};
