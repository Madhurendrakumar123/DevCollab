// Tiny in-memory stand-in for the Prisma client: just the calls the issues/activity code makes.
// $transaction snapshots state and restores it when the callback throws, so atomicity can be asserted.
function match(row, where = {}) {
  return Object.entries(where).every(([k, cond]) => {
    const v = row[k];
    if (cond && typeof cond === 'object' && !(cond instanceof Date)) {
      if ('not' in cond) return v !== cond.not;
      if ('in' in cond) return cond.in.includes(v);
      if ('gte' in cond || 'lte' in cond) return (cond.gte === undefined || v >= cond.gte) && (cond.lte === undefined || v <= cond.lte);
      return true;
    }
    return v === cond;
  });
}
const clone = (x) => JSON.parse(JSON.stringify(x), (k, v) => (typeof v === 'string' && /^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(v) ? new Date(v) : v));

function createFake() {
  let seq = 0;
  const db = { projects: [], issues: [], memberships: [], labels: [], activities: [] };
  const err = (code) => Object.assign(new Error(code), { code });
  const sortBy = (rows, orderBy = []) => [...rows].sort((a, b) => {
    for (const o of orderBy) { const [k, d] = Object.entries(o)[0]; if (a[k] !== b[k]) return (a[k] < b[k] ? -1 : 1) * (d === 'desc' ? -1 : 1); }
    return 0;
  });
  const withRels = (i) => ({
    ...i, labels: i.labels.map((l) => ({ ...l })), project: clone(db.projects.find((p) => p.id === i.projectId)),
    assignee: null, reporter: { id: i.reporterId, name: 'r' }, _count: { comments: 0, pullRequests: 0 }, pullRequests: [],
  });
  const client = {
    db,
    project: {
      update: async ({ where, data }) => {
        const p = db.projects.find((x) => match(x, where));
        if (!p) throw err('P2025');
        if (data.issueCounter?.increment) p.issueCounter += data.issueCounter.increment;
        return { ...p };
      },
    },
    issue: {
      aggregate: async ({ where }) => {
        const rows = db.issues.filter((i) => match(i, where));
        return { _max: { position: rows.length ? Math.max(...rows.map((r) => r.position)) : null } };
      },
      create: async ({ data }) => {
        const { labels, ...rest } = data;
        if (db.issues.some((i) => i.projectId === rest.projectId && i.number === rest.number)) throw err('P2002');
        const row = { id: `i${++seq}`, status: 'TODO', priority: 'MEDIUM', description: null, dueDate: null, assigneeId: null, createdAt: new Date(), updatedAt: new Date(), ...rest };
        row.labels = (labels?.create || []).map((l) => ({ issueId: row.id, labelId: l.labelId }));
        db.issues.push(row);
        return withRels(row);
      },
      findFirst: async ({ where }) => { const r = db.issues.find((i) => match(i, where)); return r ? withRels(r) : null; },
      findMany: async ({ where, orderBy, select }) => sortBy(db.issues.filter((i) => match(i, where)), orderBy).map((r) => (select ? Object.fromEntries(Object.keys(select).map((k) => [k, r[k]])) : withRels(r))),
      update: async ({ where, data }) => {
        const r = db.issues.find((i) => match(i, where));
        if (!r) throw err('P2025');
        const { labels, ...rest } = data;
        Object.assign(r, rest, { updatedAt: new Date() });
        if (labels) r.labels = (labels.create || []).map((l) => ({ issueId: r.id, labelId: l.labelId }));
        return withRels(r);
      },
      deleteMany: async ({ where }) => { const before = db.issues.length; db.issues = db.issues.filter((i) => !match(i, where)); return { count: before - db.issues.length }; },
      count: async ({ where }) => db.issues.filter((i) => match(i, where)).length,
    },
    membership: { findUnique: async ({ where }) => db.memberships.find((m) => m.userId === where.userId_organizationId.userId && m.organizationId === where.userId_organizationId.organizationId) || null },
    label: { count: async ({ where }) => db.labels.filter((l) => l.organizationId === where.organizationId && where.id.in.includes(l.id)).length },
    activity: { create: async ({ data }) => { const a = { id: `a${++seq}`, createdAt: new Date(), ...data }; db.activities.push(a); return a; } },
    $transaction: async (fn) => {
      const snap = clone({ projects: db.projects, issues: db.issues, activities: db.activities });
      try { return await fn(client); } catch (e) { db.projects = snap.projects; db.issues = snap.issues; db.activities = snap.activities; throw e; }
    },
  };
  return client;
}
module.exports = { createFake };
