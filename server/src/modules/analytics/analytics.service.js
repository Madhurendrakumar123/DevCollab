const repo = require('./analytics.repository');
const L = require('./analytics.logic');
const cache = require('../../infrastructure/cache/cache.service');
const logger = require('../../config/logger');

const TTL = 30;
const WEEKS = 8;

// Cache is best-effort: a Redis outage must never break analytics.
const cacheGet = async (k) => { try { return await cache.get(k); } catch (e) { logger.warn({ err: e.message }, 'analytics cache read failed'); return null; } };
const cacheSet = async (k, v) => { try { await cache.set(k, v, TTL); } catch (e) { logger.warn({ err: e.message }, 'analytics cache write failed'); } };

// Everything is computed from live rows. Definitions:
//  - open/pending = status != DONE; overdue = open with dueDate in the past; completionRate = DONE / all issues
//  - byPriority and workload count open issues only
//  - throughput = issues created / completed per calendar week (Mon-Sun UTC) over the last 8 weeks
//  - avgCycleTimeDays = mean(completedAt - createdAt) of issues completed in the last 90 days
async function summarize(scope, now) {
  const windowStart = L.weeklySeries(now, WEEKS, [], []).windowStart;
  const d30 = new Date(now.getTime() - 30 * L.DAY);
  const d90 = new Date(now.getTime() - 90 * L.DAY);
  const [status, priority, workload, overdue, dueSoon, unassigned, created, completed, openPRs] = await Promise.all([
    repo.byStatus(scope), repo.openByPriority(scope), repo.workload(scope), repo.overdue(scope, now),
    repo.dueSoon(scope, now, new Date(now.getTime() + 7 * L.DAY)), repo.unassigned(scope),
    repo.createdSince(scope, windowStart < d30 ? windowStart : d30),
    repo.completedSince(scope, windowStart < d90 ? windowStart : d90), repo.openPRs(scope),
  ]);
  const users = workload.length ? await repo.users(workload.map((w) => w.assigneeId)) : [];
  const names = Object.fromEntries(users.map((u) => [u.id, u.name]));
  const counts = L.zeroed(L.STATUSES, status, 'status');
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const series = L.weeklySeries(now, WEEKS, created.map((r) => r.createdAt), completed.map((r) => r.completedAt));
  return {
    totalIssues: total, byStatus: counts, byPriority: L.zeroed(L.PRIORITIES, priority, 'priority'),
    pendingIssues: total - counts.DONE, completedIssues: counts.DONE, overdueIssues: overdue, dueSoonIssues: dueSoon, unassignedIssues: unassigned,
    completionRate: L.pct(counts.DONE, total), openPullRequests: openPRs,
    createdLast30Days: created.filter((r) => new Date(r.createdAt) >= d30).length,
    completedLast30Days: completed.filter((r) => new Date(r.completedAt) >= d30).length,
    avgCycleTimeDays: L.avgCycleDays(completed.filter((r) => new Date(r.completedAt) >= d90)),
    throughput: series.buckets,
    workload: workload.map((w) => ({ userId: w.assigneeId, name: names[w.assigneeId], openIssues: w._count })).sort((a, b) => b.openIssues - a.openIssues),
  };
}

module.exports = {
  // Organization dashboard. Cache key `analytics:<orgId>` is also cleared by pullRequest.service; keep the name.
  async dashboard(orgId, now = new Date()) {
    const key = `analytics:${orgId}`;
    const hit = await cacheGet(key);
    if (hit) return hit;
    const [summary, activeProjects, projects, perStatus, perOverdue] = await Promise.all([
      summarize({ organizationId: orgId }, now), repo.projectCount(orgId), repo.projects(orgId), repo.perProjectStatus(orgId), repo.perProjectOverdue(orgId, now),
    ]);
    const overdueBy = Object.fromEntries(perOverdue.map((o) => [o.projectId, o._count]));
    const result = {
      activeProjects, ...summary, generatedAt: now.toISOString(),
      projects: projects.map((p) => {
        const c = L.zeroed(L.STATUSES, perStatus.filter((s) => s.projectId === p.id), 'status');
        const total = Object.values(c).reduce((a, b) => a + b, 0);
        return { id: p.id, key: p.key, name: p.name, status: p.status, totalIssues: total, openIssues: total - c.DONE, completedIssues: c.DONE, overdueIssues: overdueBy[p.id] || 0, progress: L.pct(c.DONE, total) };
      }),
    };
    await cacheSet(key, result);
    return result;
  },

  // Project analytics (not cached, so it always reflects the database). Returns null for a project outside the org.
  async project(orgId, projectId, now = new Date()) {
    const project = await repo.findProject(orgId, projectId);
    if (!project) return null;
    return { project, ...(await summarize({ organizationId: orgId, projectId }, now)), generatedAt: now.toISOString() };
  },
};
