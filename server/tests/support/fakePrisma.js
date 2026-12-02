// In-memory stand-in for the Prisma client, covering exactly the operations Part 8 uses. It models: unique
// constraints (P2002), compare-and-set updateMany, createMany skipDuplicates, increments, OR/AND/in/lt/lte filters and
// interactive transactions with ROLLBACK. Transactions are serialised (like the advisory locks would). It does NOT
// model SQL semantics, isolation levels or real concurrency: see docs/part8 "Known limitations".
let seq = 0;
const cuid = () => `id${String(++seq).padStart(6, '0')}`;
const clone = (v) => structuredClone(v);

const SPEC = {
  webhookDelivery: { uniques: [['deliveryId']], defaults: () => ({ status: 'RECEIVED', attempts: 0, nextAttemptAt: new Date(), receivedAt: new Date(), lockedAt: null, lockedBy: null, lastError: null, result: null, processedAt: null, action: null, installationId: null }) },
  outboxEvent: { uniques: [], defaults: () => ({ attempts: 0, availableAt: new Date(), createdAt: new Date(), processedAt: null, failedAt: null, lockedAt: null, lockedBy: null, lastError: null }) },
  githubInstallation: { uniques: [['installationId']], defaults: () => ({}) },
  repository: { uniques: [['organizationId', 'githubId']], defaults: () => ({ isPrivate: false, projectId: null }) },
  project: { uniques: [['organizationId', 'key']], defaults: () => ({}) },
  issue: { uniques: [['projectId', 'number']], defaults: () => ({ status: 'TODO', position: 0, branchName: null, completedAt: null, assigneeId: null, createdAt: new Date() }) },
  pullRequest: { uniques: [['repositoryId', 'number']], defaults: () => ({ state: 'OPEN', isDraft: false, issueId: null, branchName: null, authorLogin: null, mergedAt: null, githubUpdatedAt: null, createdAt: new Date() }) },
  commit: { uniques: [['repositoryId', 'sha']], defaults: () => ({ issueId: null }) },
  activity: { uniques: [], defaults: () => ({ createdAt: new Date() }) },
  notification: { uniques: [['userId', 'dedupeKey']], defaults: () => ({ readAt: null, createdAt: new Date() }) },
};

const same = (a, b) => (a instanceof Date && b instanceof Date ? a.getTime() === b.getTime() : a === b);
const cmp = (a, b) => (a instanceof Date ? a.getTime() - b.getTime() : a < b ? -1 : a > b ? 1 : 0);

// Compound unique selectors (e.g. repositoryId_number: {...}) are flattened into plain field filters.
function flatten(where = {}) {
  const out = {};
  for (const [k, v] of Object.entries(where)) {
    if (['OR', 'AND', 'NOT'].includes(k)) out[k] = v;
    else if (/_/.test(k) && v && typeof v === 'object' && !(v instanceof Date) && !Object.keys(v).some((x) => ['in', 'notIn', 'lt', 'lte', 'gt', 'gte', 'not', 'equals'].includes(x)) && !['repository', 'issue'].includes(k)) Object.assign(out, v);
    else out[k] = v;
  }
  return out;
}
function matches(row, where = {}) {
  for (const [k, v] of Object.entries(flatten(where))) {
    if (k === 'OR') { if (!v.some((w) => matches(row, w))) return false; continue; }
    if (k === 'AND') { if (!(Array.isArray(v) ? v : [v]).every((w) => matches(row, w))) return false; continue; }
    const val = row[k];
    if (v && typeof v === 'object' && !(v instanceof Date)) {
      for (const [op, x] of Object.entries(v)) {
        if (op === 'in' && !x.some((y) => same(y, val))) return false;
        if (op === 'notIn' && x.some((y) => same(y, val))) return false;
        if (op === 'not' && same(x, val)) return false;
        if (op === 'equals' && !same(x, val)) return false;
        if (op === 'lt' && !(val != null && cmp(val, x) < 0)) return false;
        if (op === 'lte' && !(val != null && cmp(val, x) <= 0)) return false;
        if (op === 'gt' && !(val != null && cmp(val, x) > 0)) return false;
        if (op === 'gte' && !(val != null && cmp(val, x) >= 0)) return false;
      }
    } else if (!same(v, val === undefined ? null : val)) return false;
  }
  return true;
}
const applyData = (row, data, undo = null) => { if (undo) { const before = clone(row); undo.push(() => { for (const k of Object.keys(row)) delete row[k]; Object.assign(row, before); }); } for (const [k, v] of Object.entries(data)) row[k] = v && typeof v === 'object' && 'increment' in v ? (row[k] ?? 0) + v.increment : v; };

function createFake() {
  const tables = Object.fromEntries(Object.keys(SPEC).map((t) => [t, []]));
  const state = { locks: [], hooks: [], calls: [] };
  const hook = (table, op) => { state.calls.push(`${table}.${op}`); for (const h of state.hooks) h(table, op); };
  const model = (t, undo = null) => {
    const spec = SPEC[t];
    const find = (where) => tables[t].filter((r) => matches(r, where));
    const insert = (data) => {
      for (const u of spec.uniques) {
        if (tables[t].some((r) => u.every((f) => same(r[f], data[f])))) { const e = new Error(`Unique constraint failed on ${t}(${u})`); e.code = 'P2002'; throw e; }
      }
      const row = { id: cuid(), ...spec.defaults(), ...data };
      tables[t].push(row);
      if (undo) undo.push(() => { tables[t].splice(tables[t].indexOf(row), 1); });
      return row;
    };
    const api = {
      async create({ data }) { hook(t, 'create'); return clone(insert({ ...data })); },
      async createMany({ data, skipDuplicates }) {
        hook(t, 'createMany'); let count = 0;
        for (const d of data) { try { insert({ ...d }); count += 1; } catch (e) { if (!(skipDuplicates && e.code === 'P2002')) throw e; } }
        return { count };
      },
      async findUnique({ where }) { hook(t, 'findUnique'); const r = find(where)[0]; return r ? clone(r) : null; },
      async findFirst({ where } = {}) { hook(t, 'findFirst'); const r = find(where)[0]; return r ? clone(r) : null; },
      async findMany({ where, orderBy, take, select } = {}) {
        hook(t, 'findMany'); let rows = find(where).map(clone);
        if (orderBy) { const [[f, d]] = Object.entries(Array.isArray(orderBy) ? orderBy[0] : orderBy); rows.sort((a, b) => cmp(a[f], b[f]) * (d === 'desc' ? -1 : 1)); }
        if (take) rows = rows.slice(0, take);
        return select ? rows.map((r) => Object.fromEntries(Object.keys(select).map((k) => [k, r[k]]))) : rows;
      },
      async update({ where, data }) { hook(t, 'update'); const r = find(where)[0]; if (!r) { const e = new Error('not found'); e.code = 'P2025'; throw e; } applyData(r, data, undo); return clone(r); },
      async updateMany({ where, data }) { hook(t, 'updateMany'); const rows = find(where); rows.forEach((r) => applyData(r, data, undo)); return { count: rows.length }; },
      async upsert({ where, update, create }) {
        hook(t, 'upsert'); const r = find(where)[0];
        if (r) { applyData(r, update, undo); return clone(r); }
        return clone(insert({ ...create }));
      },
      async count({ where } = {}) { hook(t, 'count'); return find(where).length; },
      async aggregate({ where }) { hook(t, 'aggregate'); const v = find(where).map((r) => r.position).filter((x) => x != null); return { _max: { position: v.length ? Math.max(...v) : null } }; },
      async deleteMany({ where } = {}) { hook(t, 'deleteMany'); const gone = find(where); gone.forEach((r) => tables[t].splice(tables[t].indexOf(r), 1)); if (undo) undo.push(() => tables[t].push(...gone)); return { count: gone.length }; },
    };
    return api;
  };

  const build = (undo) => {
    const c = {};
    for (const t of Object.keys(SPEC)) c[t] = model(t, undo);
    c.$executeRaw = async (strings, ...values) => { state.locks.push(values[0]); return 0; };
    return c;
  };
  const client = build(null);
  let chain = Promise.resolve();
  // Transactions are serialised (as the advisory locks would) and roll back ONLY writes made through the tx client;
  // writes by other "connections" (the plain client / direct table edits) survive, like in a real database.
  client.$transaction = (fn) => {
    const run = chain.then(async () => {
      const undo = [];
      try {
        const out = await fn(build(undo));
        if (state.failCommit) throw new Error('commit failed'); // simulates a failure at COMMIT time
        return out;
      } catch (e) { undo.reverse().forEach((u) => u()); throw e; }
    });
    chain = run.catch(() => {});
    return run;
  };
  client.$reset = () => { Object.values(tables).forEach((a) => { a.length = 0; }); state.locks = []; state.hooks = []; state.calls = []; state.failCommit = false; };
  client.$state = state;
  client.$table = (t) => tables[t];
  client.$seed = (t, row) => { const r = { id: cuid(), ...SPEC[t].defaults(), ...row }; tables[t].push(r); return r; };
  return client;
}
module.exports = { createFake };
