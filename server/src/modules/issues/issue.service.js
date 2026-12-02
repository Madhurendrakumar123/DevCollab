const repo = require('./issue.repository');
const { buildWhere, buildOrderBy } = require('./issue.filters');
const { diffIssue } = require('./issue.diff');
const workflow = require('./issue.workflow');
const activity = require('../activity/activity.service');
const AppError = require('../../shared/errors/AppError');
const policy = require('../../policies/issue.policy');
const logger = require('../../config/logger');
const cache = require('../../infrastructure/cache/cache.service');
const { emitToOrg } = require('../../infrastructure/sockets/socket');
const EV = require('../../infrastructure/sockets/socketEvents');
const notifications = require('../notifications/notification.service');

const keyOf = (projectKey, number) => `${projectKey}-${number}`;

// Uses the project loaded through the issue itself (issue.projectId in the DB), never an id from the client.
const assertProjectNotArchived = (issue) => {
  if (issue.project.status === 'ARCHIVED') throw AppError.conflict('Issues in archived projects cannot be modified or deleted');
};

async function validateRefs(orgId, { assigneeId, labelIds }) {
  // Cross-tenant guard: assignees and labels must belong to the same organization.
  if (assigneeId && !(await repo.assigneeIsMember(orgId, assigneeId))) throw AppError.badRequest('Assignee is not a member of this organization');
  if (labelIds?.length && (await repo.validLabelCount(orgId, labelIds)) !== new Set(labelIds).size) throw AppError.badRequest('Invalid label');
}

// Cache, socket and notification side effects run AFTER the transaction commits and can never fail the request.
async function afterCommit(orgId, work) {
  try { await cache.del(`analytics:${orgId}`); } catch (e) { logger.warn({ err: e.message }, 'analytics cache invalidation failed'); }
  try { await work?.(); } catch (e) { logger.warn({ err: e.message }, 'issue side effect failed'); }
}

// Gives the card its place at the end of the column, or, after a drag, renumbers the column if two cards
// ended up (almost) on the same position. Returns true when other cards were renumbered.
async function settleColumn(tx, issue) {
  const near = await repo.positionsNear(issue.projectId, issue.status, issue.id, issue.position, workflow.MIN_GAP, tx);
  if (!workflow.collides(issue.position, near)) return false;
  const plan = workflow.rebalancePlan(await repo.columnCards(issue.projectId, issue.status, tx));
  for (const step of plan) await repo.setPosition(step.id, step.position, tx);
  return plan.length > 0;
}

module.exports = {
  async list(orgId, filters, page, projectId) {
    const where = buildWhere(orgId, filters, projectId);
    const [items, total] = await Promise.all([repo.list(where, buildOrderBy(filters), page), repo.count(where)]);
    return { items, total };
  },

  async get(orgId, id) {
    const issue = await repo.findInOrg(orgId, id);
    if (!issue) throw AppError.notFound('Issue not found');
    return { ...issue, key: keyOf(issue.project.key, issue.number) };
  },

  async create(org, project, userId, data) {
    if (project.status === 'ARCHIVED') throw AppError.conflict('Archived projects cannot receive new issues');
    // Reporter is always the authenticated caller (never taken from the body) and must belong to this organization.
    if (!(await repo.membership(org.id, userId))) throw AppError.forbidden();
    const input = {
      title: data.title, description: data.description ?? null, status: data.status, priority: data.priority,
      dueDate: data.dueDate ?? null, assigneeId: data.assigneeId ?? null, labelIds: data.labelIds,
    };
    Object.keys(input).forEach((k) => input[k] === undefined && delete input[k]);
    await validateRefs(org.id, input);

    const { issue, projectKey } = await repo.transaction(async (tx) => {
      const created = await repo.create(org.id, project.id, userId, input, tx);
      await activity.record({
        organizationId: org.id, actorId: userId, entityType: 'ISSUE', entityId: created.issue.id, action: 'CREATED',
        metadata: { title: created.issue.title, key: keyOf(created.projectKey, created.issue.number), projectId: project.id, status: created.issue.status, priority: created.issue.priority },
      }, tx);
      return created;
    });
    const key = keyOf(projectKey, issue.number);
    await afterCommit(org.id, async () => {
      if (issue.assigneeId && issue.assigneeId !== userId) await notifications.notify(issue.assigneeId, 'ISSUE_ASSIGNED', { issueId: issue.id, key, title: issue.title });
      emitToOrg(org.id, EV.ISSUE_CREATED, { ...issue, key });
    });
    return { ...issue, key };
  },

  async update(org, userId, id, data) {
    await validateRefs(org.id, data);

    const { existing, updated, changed, reordered } = await repo.transaction(async (tx) => {
      const current = await repo.findInOrg(org.id, id, tx);
      if (!current) throw AppError.notFound('Issue not found');
      assertProjectNotArchived(current);
      const d = diffIssue(current, data);
      if (!d.hasChanges) return { existing: current, updated: current, changed: false };
      if (d.statusChange) workflow.assertTransition(d.statusChange.from, d.statusChange.to);

      const patch = { ...d.patch };
      if (d.statusChange) {
        patch.completedAt = d.statusChange.to === 'DONE' ? new Date() : null;
        // Moved column without an explicit slot: go to the bottom of the target column.
        if (patch.position === undefined) patch.position = workflow.nextPosition(await repo.maxPosition(current.projectId, d.statusChange.to, id, tx));
      }
      let row = await repo.update(org.id, id, patch, tx);

      const log = (action, metadata) => activity.record({ organizationId: org.id, actorId: userId, entityType: 'ISSUE', entityId: id, action, metadata }, tx);
      const base = { key: keyOf(current.project.key, current.number), projectId: current.projectId };
      if (d.statusChange) await log(d.statusChange.to === 'DONE' ? 'COMPLETED' : 'STATUS_CHANGED', { ...d.statusChange, ...base, ...(d.statusChange.from === 'DONE' && { reopened: true }) });
      if (d.assigneeChange) await log('ASSIGNED', { ...d.assigneeChange, ...base });
      if (d.fields.length) await log('UPDATED', { fields: d.fields, changes: d.changes, ...base });

      let reordered = false;
      if (patch.position !== undefined && (await settleColumn(tx, { id, projectId: current.projectId, status: row.status, position: row.position }))) {
        row = await repo.findInOrg(org.id, id, tx); // our own position may have been renumbered
        reordered = true;
      }
      return { existing: current, updated: row, changed: true, reordered };
    });

    const key = keyOf(existing.project.key, existing.number);
    if (!changed) return { ...updated, key };
    const result = { ...updated, key };
    await afterCommit(org.id, async () => {
      const newAssignee = data.assigneeId ?? null;
      if (newAssignee && newAssignee !== existing.assigneeId && newAssignee !== userId) await notifications.notify(newAssignee, 'ISSUE_ASSIGNED', { issueId: id, key, title: updated.title });
      // A renumbered column changed other cards too: send a bare id so open boards refetch instead of patching one card.
      emitToOrg(org.id, EV.ISSUE_UPDATED, reordered ? { id, projectId: existing.projectId, reordered: true } : result);
    });
    return result;
  },

  // Permission is checked here (after loading the issue inside the org) so check and delete use the same row.
  async remove(org, actor, id) {
    const issue = await repo.findInOrg(org.id, id);
    if (!issue) throw AppError.notFound('Issue not found');
    if (!policy.canDelete(actor.role, issue, actor.id)) throw AppError.forbidden();
    assertProjectNotArchived(issue);
    await repo.transaction(async (tx) => {
      const { count } = await repo.remove(org.id, id, tx);
      if (count !== 1) throw AppError.notFound('Issue not found');
      await activity.record({
        organizationId: org.id, actorId: actor.id, entityType: 'ISSUE', entityId: id, action: 'DELETED',
        metadata: { title: issue.title, key: keyOf(issue.project.key, issue.number), projectId: issue.projectId, status: issue.status },
      }, tx);
    });
    await afterCommit(org.id, async () => emitToOrg(org.id, EV.ISSUE_UPDATED, { id, projectId: issue.projectId, deleted: true }));
  },
};
