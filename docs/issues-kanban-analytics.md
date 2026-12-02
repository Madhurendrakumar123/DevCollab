# Issues, Kanban, Activity & Analytics (Part 5)

All routes are under `/api/organizations/:orgId` and require a bearer token. Cross-tenant ids always return 404.

## Issues
| Method & path | Role | Notes |
|---|---|---|
| `GET /projects/:projectId/issues` | Viewer | Project board / list |
| `GET /issues` | Viewer | Whole organization (same query params, plus `projectId`) |
| `POST /projects/:projectId/issues` | Member | Body: `title` (req), `description`, `status`, `priority`, `dueDate`, `assigneeId`, `labelIds`. Reporter = caller. 409 if the project is archived |
| `GET /issues/:issueId` | Viewer | Includes `key` (e.g. `DEV-12`), project, pull requests |
| `PATCH /issues/:issueId` | Member | Any subset of the create fields plus `position`; at least one field |
| `DELETE /issues/:issueId` | Member (own) / Admin (any) | 204 |

**List query:** `status`, `priority`, `assigneeId` (id or `unassigned`), `reporterId`, `labelId`, `projectId` (org list only), `q` (title, description, or a key like `DEV-12`), `overdue=true`, `dueAfter`, `dueBefore`, `sort` (`position` default | `createdAt` | `updatedAt` | `dueDate` | `priority` | `number` | `title`), `order` (`asc`|`desc`), `page`, `limit` (max 200, default 50). Response `{ items, total, page, limit }`. Default order is kanban order (status, position, id); other sorts tie-break on id so paging is stable; `dueDate` sorts nulls last.

**Numbering:** per project, atomic (`Project.issueCounter` row lock inside the create transaction). Numbers are never reused, even after deletes.

**Status transitions** (`issues/issue.workflow.js`, one table to edit): everything is allowed except `DONE -> IN_REVIEW`; refused with `409 INVALID_STATUS_TRANSITION` and `details: { from, to, allowed }`. GitHub-driven moves (pull request webhooks) bypass this on purpose. Entering DONE sets `completedAt`; leaving DONE clears it.

**Kanban:** `PATCH { status, position }` as the client already sends. A column change without `position` appends to the bottom of the target column. If a drop lands within 1e-6 of another card (concurrent drags, or exhausted fractional precision) the column is renumbered 1..n in the same transaction and a `issue:updated` socket event `{ id, projectId, reordered: true }` tells boards to refetch. Pure reorders are not written to the activity log.

**Validation:** assignee must be a member of the same organization; labels must belong to it; duplicate labels are collapsed; `""` assignee means unassigned; dates are `YYYY-MM-DD` or ISO datetimes (2000-2100); unknown body fields (reporterId, organizationId, ...) are ignored.

## Activity
`GET /activity?entityType=&entityId=&actorId=&action=&page=&limit=` (Viewer, max 100) returns a plain array, newest first, always filtered by the organization.
Issue events are written in the **same transaction** as the change they describe:

| action | metadata |
|---|---|
| `CREATED` | `title, key, projectId, status, priority` |
| `STATUS_CHANGED` / `COMPLETED` | `from, to, key, projectId` (+ `reopened: true` when leaving DONE) |
| `ASSIGNED` | `from, to, key, projectId` (`to: null` = unassigned) |
| `UPDATED` | `fields: [...]`, `changes: { field: {from,to} }` (description only `{changed:true}`; labels `{added,removed}`) - only fields that really changed |
| `DELETED` | `title, key, projectId, status` |

A save that changes nothing (the web form sends every field every time) writes nothing.

## Analytics
- `GET /analytics` (Viewer): organization dashboard, cached 30 s under `analytics:<orgId>`; cleared on every issue create/update/delete (and by the pull-request service).
- `GET /analytics/projects/:projectId` (Viewer): same figures for one project, **not cached**.

Fields: `totalIssues, byStatus, pendingIssues, completedIssues, overdueIssues, completionRate, openPullRequests, workload[]` (unchanged) plus `byPriority` (open issues), `dueSoonIssues` (next 7 days), `unassignedIssues` (open), `createdLast30Days`, `completedLast30Days`, `avgCycleTimeDays` (issues completed in the last 90 days, null if none), `throughput[]` (8 Mon-Sun UTC weeks of `{weekStart, created, completed}`), `generatedAt`. The org response adds `activeProjects` and `projects[]` (per-project totals/open/completed/overdue/progress); the project response adds `project`. Everything is computed from live rows; nothing is stored.
