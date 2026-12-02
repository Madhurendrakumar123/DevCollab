// Pure builders for the issue list query (filters, search, sorting). Always scoped by organization.
const KEY_RE = /^([A-Za-z][A-Za-z0-9]{1,9})-(\d{1,9})$/; // "DEV-12"

const SORTABLE = ['position', 'createdAt', 'updatedAt', 'dueDate', 'priority', 'number', 'title'];

function buildWhere(orgId, f = {}, projectId, now = new Date()) {
  const and = [];
  if (f.status) and.push({ status: f.status });
  if (f.priority) and.push({ priority: f.priority });
  if (f.assigneeId) and.push({ assigneeId: f.assigneeId === 'unassigned' ? null : f.assigneeId });
  if (f.reporterId) and.push({ reporterId: f.reporterId });
  if (f.labelId) and.push({ labels: { some: { labelId: f.labelId } } });
  if (f.dueAfter) and.push({ dueDate: { gte: f.dueAfter } });
  if (f.dueBefore) and.push({ dueDate: { lte: f.dueBefore } });
  if (f.overdue) and.push({ status: { not: 'DONE' }, dueDate: { lt: now } });
  if (f.q) {
    const q = f.q.trim();
    const or = [{ title: { contains: q, mode: 'insensitive' } }, { description: { contains: q, mode: 'insensitive' } }];
    const m = KEY_RE.exec(q);
    if (m) or.push({ number: Number(m[2]), project: { key: m[1].toUpperCase() } });
    and.push({ OR: or });
  }
  // The org (and the project, when given) always win: a client-supplied projectId can only narrow within the org.
  const scopedProject = projectId || f.projectId;
  return { organizationId: orgId, ...(scopedProject && { projectId: scopedProject }), ...(and.length && { AND: and }) };
}

function buildOrderBy({ sort, order = 'asc' } = {}) {
  if (!sort || sort === 'position') return [{ status: 'asc' }, { position: order }, { id: 'asc' }]; // kanban order (enum order = column order)
  const dir = order === 'desc' ? 'desc' : 'asc';
  const primary = sort === 'dueDate' ? { dueDate: { sort: dir, nulls: 'last' } } : { [sort]: dir };
  return [primary, { id: 'asc' }]; // id tie-break keeps pagination stable
}

module.exports = { buildWhere, buildOrderBy, SORTABLE, KEY_RE };
