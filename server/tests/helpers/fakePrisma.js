// In-memory stand-in for the Prisma client, covering ONLY what the organizations / memberships / invitations
// modules use. It really evaluates `where` filters (so a query that forgets organizationId returns other tenants'
// rows), enforces unique constraints (P2002), rolls transactions back, and emulates `SELECT ... FOR UPDATE`.
// It is NOT Postgres: real locking, isolation levels and SQL are not exercised by it.
const RELATIONS = { membership: { user: 'user', organization: 'organization' }, invitation: { organization: 'organization' } };
const UNIQUES = { user: [['email']], organization: [['slug']], membership: [['userId', 'organizationId']], invitation: [['tokenHash']] };
const DEFAULTS = { membership: () => ({ role: 'MEMBER' }), invitation: () => ({ status: 'PENDING', role: 'MEMBER' }) };
const MODELS = ['user', 'organization', 'membership', 'invitation', 'project', 'issue', 'outboxEvent'];

let seq = 0;
const state = { rows: {}, locks: new Map(), lockingEnabled: true, failNext: null, queryLog: [] };
const reset = () => { MODELS.forEach((m) => { state.rows[m] = []; }); state.locks.clear(); state.lockingEnabled = true; state.failNext = null; state.queryLog = []; };
const tick = () => new Promise((r) => setImmediate(r));
const clone = (o) => (o === null || o === undefined ? o : structuredClone(o));
const err = (code, msg) => Object.assign(new Error(msg), { code });

function opMatch(v, cond) {
  const val = v instanceof Date ? v.getTime() : v;
  const c = (x) => (x instanceof Date ? x.getTime() : x);
  return Object.entries(cond).every(([op, arg]) => {
    if (op === 'mode') return true;
    if (op === 'equals') return cond.mode === 'insensitive' ? String(val).toLowerCase() === String(arg).toLowerCase() : val === c(arg);
    if (op === 'in') return arg.includes(val);
    if (op === 'not') return val !== c(arg);
    if (op === 'gt') return val > c(arg);
    if (op === 'gte') return val >= c(arg);
    if (op === 'lt') return val < c(arg);
    if (op === 'lte') return val <= c(arg);
    throw new Error(`fakePrisma: unsupported operator ${op}`);
  });
}
function matches(model, row, where = {}) {
  return Object.entries(where).every(([k, cond]) => {
    if (UNIQUES[model]?.some((u) => u.length > 1 && u.join('_') === k)) return Object.entries(cond).every(([f, x]) => row[f] === x);
    const rel = RELATIONS[model]?.[k];
    if (rel) { const related = state.rows[rel].find((r) => r.id === row[`${k}Id`]); return !!related && matches(rel, related, cond); }
    if (cond !== null && typeof cond === 'object' && !(cond instanceof Date)) return opMatch(row[k], cond);
    return (cond instanceof Date ? cond.getTime() : cond) === (row[k] instanceof Date ? row[k].getTime() : row[k]);
  });
}
function project(model, row, { include, select } = {}) {
  let out = clone(row);
  Object.entries(include || {}).forEach(([rel, opt]) => {
    const target = RELATIONS[model][rel];
    const related = state.rows[target].find((r) => r.id === row[`${rel}Id`]);
    out[rel] = related ? project(target, related, opt === true ? {} : opt) : null;
  });
  if (select) out = Object.fromEntries(Object.keys(select).filter((k) => select[k]).map((k) => [k, out[k]]));
  return out;
}

function client(journal) {
  const log = (fn) => { if (journal) journal.push(fn); };
  const insert = (model, data) => {
    const row = { id: `${model[0]}${++seq}`, createdAt: new Date(), ...(DEFAULTS[model]?.() || {}), ...data };
    for (const u of UNIQUES[model] || []) {
      if (state.rows[model].some((r) => u.every((f) => r[f] === row[f]))) throw err('P2002', `Unique constraint failed on ${u.join(',')}`);
    }
    state.rows[model].push(row); log(() => { state.rows[model] = state.rows[model].filter((r) => r !== row); });
    return row;
  };
  const patch = (model, row, data) => { const before = { ...row }; Object.assign(row, data); log(() => Object.assign(row, before)); };
  const drop = (model, row) => {
    const i = state.rows[model].indexOf(row); state.rows[model].splice(i, 1); log(() => state.rows[model].splice(i, 0, row));
    if (model === 'organization') ['membership', 'invitation', 'project', 'issue'].forEach((m) => state.rows[m].filter((r) => r.organizationId === row.id).forEach((r) => drop(m, r)));
  };
  const hook = async (name) => { await tick(); if (state.failNext === name) { state.failNext = null; throw err('P2002', `injected failure ${name}`); } };
  const unique = (model, where) => state.rows[model].find((r) => matches(model, r, where)) || null;

  const make = (model) => ({
    async findUnique(a) { await tick(); const r = unique(model, a.where); return r ? project(model, r, a) : null; },
    async findFirst(a = {}) { await tick(); const r = state.rows[model].find((x) => matches(model, x, a.where)); return r ? project(model, r, a) : null; },
    async findMany(a = {}) {
      await tick();
      let rows = state.rows[model].filter((x) => matches(model, x, a.where));
      const ob = Array.isArray(a.orderBy) ? a.orderBy[0] : a.orderBy;
      if (ob) { const [k, d] = Object.entries(ob)[0]; rows = [...rows].sort((x, y) => (x[k] > y[k] ? 1 : -1) * (d === 'desc' ? -1 : 1)); }
      return rows.map((r) => project(model, r, a));
    },
    async count(a = {}) { await tick(); return state.rows[model].filter((x) => matches(model, x, a.where)).length; },
    async create(a) {
      await hook(`${model}.create`);
      const { memberships, ...data } = a.data;
      const row = insert(model, data);
      if (model === 'organization' && memberships?.create) insert('membership', { ...memberships.create, organizationId: row.id });
      return project(model, row, a);
    },
    async update(a) { await tick(); const r = unique(model, a.where); if (!r) throw err('P2025', 'Record not found'); patch(model, r, a.data); return project(model, r, a); },
    async updateMany(a) { await tick(); const rs = state.rows[model].filter((x) => matches(model, x, a.where)); rs.forEach((r) => patch(model, r, a.data)); return { count: rs.length }; },
    async delete(a) { await tick(); const r = unique(model, a.where); if (!r) throw err('P2025', 'Record not found'); drop(model, r); return clone(r); },
    async deleteMany(a) { await tick(); const rs = state.rows[model].filter((x) => matches(model, x, a.where)); rs.forEach((r) => drop(model, r)); return { count: rs.length }; },
  });
  const c = Object.fromEntries(MODELS.map((m) => [m, make(m)]));
  c.$queryRaw = async (strings, ...values) => {
    const sql = strings.join('?'); state.queryLog.push({ sql, values });
    if (journal && /FOR UPDATE/i.test(sql) && state.lockingEnabled) {
      const key = String(values[0]);
      while (state.locks.has(key) && state.locks.get(key) !== journal) await state.locks.get(key).released;
      if (!state.locks.has(key)) { state.locks.set(key, journal); journal.keys.push(key); }
    }
    await tick(); return [];
  };
  return c;
}

const prisma = {
  ...client(null),
  async $transaction(arg) {
    if (Array.isArray(arg)) return Promise.all(arg);
    const journal = []; journal.keys = []; let release; journal.released = new Promise((r) => { release = r; });
    const done = () => { journal.keys.forEach((k) => state.locks.delete(k)); release(); };
    try { const out = await arg(client(journal)); done(); return out; }
    catch (e) { journal.slice().reverse().forEach((undo) => undo()); done(); throw e; } // rollback
  },
};

// Test helpers (not part of the Prisma API).
const seed = {
  user: (o = {}) => { const n = ++seq; return insertRaw('user', { email: `u${n}@x.test`, name: `U${n}`, passwordHash: 'x', emailVerified: true, ...o }); },
  org: (o = {}) => { const n = ++seq; return insertRaw('organization', { name: `Org${n}`, slug: `org-${n}`, ...o }); },
  member: (organizationId, userId, role = 'MEMBER') => insertRaw('membership', { organizationId, userId, role }),
  invitation: (o) => insertRaw('invitation', { status: 'PENDING', role: 'MEMBER', expiresAt: new Date(Date.now() + 86_400_000), ...o }),
};
function insertRaw(model, data) {
  const row = { id: `${model[0]}${++seq}`, createdAt: new Date(), ...(DEFAULTS[model]?.() || {}), ...data };
  state.rows[model].push(row); return clone(row);
}
reset();
module.exports = { prisma, state, reset, seed };
