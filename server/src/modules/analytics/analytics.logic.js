// Pure helpers for analytics: no I/O, `now` is always injected.
const DAY = 86400000;
const STATUSES = ['TODO', 'IN_PROGRESS', 'IN_REVIEW', 'DONE'];
const PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'];

const zeroed = (keys, grouped, field) => {
  const out = Object.fromEntries(keys.map((k) => [k, 0]));
  for (const g of grouped) if (g[field] in out) out[g[field]] = g._count;
  return out;
};

// Monday 00:00 UTC of the week containing `d`.
function weekStart(d) {
  const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7));
  return x;
}

/** Last `weeks` calendar weeks (oldest first), each counting issues created and completed inside it. */
function weeklySeries(now, weeks, createdDates, completedDates) {
  const first = weekStart(now);
  first.setUTCDate(first.getUTCDate() - 7 * (weeks - 1));
  const buckets = Array.from({ length: weeks }, (_, i) => ({ weekStart: new Date(first.getTime() + i * 7 * DAY).toISOString().slice(0, 10), created: 0, completed: 0 }));
  const place = (d, field) => {
    const i = Math.floor((new Date(d).getTime() - first.getTime()) / (7 * DAY));
    if (i >= 0 && i < weeks) buckets[i][field] += 1;
  };
  createdDates.forEach((d) => place(d, 'created'));
  completedDates.forEach((d) => place(d, 'completed'));
  return { buckets, windowStart: first };
}

/** Mean days from creation to completion; null when nothing was completed. */
function avgCycleDays(rows) {
  const spans = rows.filter((r) => r.completedAt).map((r) => (new Date(r.completedAt) - new Date(r.createdAt)) / DAY).filter((n) => n >= 0);
  return spans.length ? Math.round((spans.reduce((a, b) => a + b, 0) / spans.length) * 10) / 10 : null;
}

const pct = (part, whole) => (whole ? Math.round((part / whole) * 100) : 0);

module.exports = { DAY, STATUSES, PRIORITIES, zeroed, weekStart, weeklySeries, avgCycleDays, pct };
