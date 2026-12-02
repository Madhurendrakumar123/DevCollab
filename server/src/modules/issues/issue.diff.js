// Pure: compares an existing issue with a validated PATCH body so we only write, and log, what really changed.
// (The web form sends the whole issue on every save, so naive "keys in body" logging would be inaccurate.)
const ts = (d) => (d ? new Date(d).getTime() : null);
const iso = (d) => (d ? new Date(d).toISOString() : null);

function diffIssue(existing, data) {
  const patch = {};
  const changes = {}; // field -> { from, to } (descriptions are flagged, never copied into the log)
  const has = (k) => data[k] !== undefined;

  if (has('title') && data.title !== existing.title) { patch.title = data.title; changes.title = { from: existing.title, to: data.title }; }
  if (has('description') && (data.description ?? null) !== (existing.description ?? null)) { patch.description = data.description ?? null; changes.description = { changed: true }; }
  if (has('priority') && data.priority !== existing.priority) { patch.priority = data.priority; changes.priority = { from: existing.priority, to: data.priority }; }
  if (has('dueDate') && ts(data.dueDate) !== ts(existing.dueDate)) { patch.dueDate = data.dueDate ?? null; changes.dueDate = { from: iso(existing.dueDate), to: iso(data.dueDate) }; }

  const statusChange = has('status') && data.status !== existing.status ? { from: existing.status, to: data.status } : null;
  if (statusChange) patch.status = data.status;

  const assigneeChange = has('assigneeId') && (data.assigneeId ?? null) !== (existing.assigneeId ?? null) ? { from: existing.assigneeId ?? null, to: data.assigneeId ?? null } : null;
  if (assigneeChange) patch.assigneeId = assigneeChange.to;

  let labelsChange = null;
  if (has('labelIds')) {
    const before = new Set((existing.labels || []).map((l) => l.labelId));
    const after = new Set(data.labelIds);
    const added = [...after].filter((x) => !before.has(x));
    const removed = [...before].filter((x) => !after.has(x));
    if (added.length || removed.length) { labelsChange = { added, removed }; patch.labelIds = [...after]; changes.labels = labelsChange; }
  }

  const positionChange = has('position') && data.position !== existing.position;
  if (positionChange) patch.position = data.position;

  // Fields that get a single "UPDATED" activity row (status and assignee have their own actions).
  const fields = Object.keys(changes);
  const hasChanges = Boolean(statusChange || assigneeChange || positionChange || fields.length);
  return { patch, changes, fields, statusChange, assigneeChange, labelsChange, positionChange, hasChanges };
}

module.exports = { diffIssue };
