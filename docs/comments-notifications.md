# Comments, mentions and notifications (Part 6)

## API
All routes require a bearer token. Notification routes act only on the caller's own notifications (`req.user.id`); an id that belongs to someone else returns 404, never 403/200.

### Comments — `/api/organizations/:orgId/issues/:issueId/comments`
| Method | Path | Role | Notes |
|---|---|---|---|
| GET | `/` | VIEWER | Array, oldest first. Optional `?page=&limit=` (limit ≤ 200); without them the whole thread (max 1000) is returned, as before |
| POST | `/` | MEMBER | `{ body }` (trimmed, 1–10000). Response is the comment plus `mentions: [userId]` |
| PATCH | `/:commentId` | MEMBER | Author only. Only newly added mentions are validated/notified |
| DELETE | `/:commentId` | MEMBER | Author, or ADMIN/OWNER |

Mention format is unchanged: `@[userId]`. Every mentioned id must be a member of the issue's organization, otherwise `400` with `details.invalidMentionIds`; max 20 distinct mentions per comment.

### Notifications — `/api/notifications`
| Method | Path | Notes |
|---|---|---|
| GET | `/` | `?unread=true&page=&limit=`. Returns `{ items, total, page, limit, unread }` (`items`/`unread` unchanged) |
| GET | `/unread-count` | `{ unread }` |
| POST | `/read-all` | `{ ok, updated }` |
| POST | `/:id/read` | idempotent; 404 if not yours |
| POST | `/:id/unread` | 404 if not yours |
| DELETE | `/:id` | 204; 404 if not yours |
| GET | `/preferences` | `{ preferences: [{ type, inApp, email }] }` for every type, defaults merged in |
| PUT | `/preferences` | `{ preferences: [{ type, inApp?, email? }] }` |

Types: `MENTION`, `COMMENT`, `ISSUE_ASSIGNED`, `PR_MERGED`. Email defaults: on for MENTION and ISSUE_ASSIGNED, off for COMMENT and PR_MERGED; in-app on for all.

## For other parts
`notifications.notify(userId, type, payload, opts?)` keeps its original 3-argument form, so issues (assignment) and pullRequests (PR_MERGED) keep working unchanged. Optional `opts = { organizationId, dedupeKey }`; without `organizationId` it is derived from `payload.issueId`. It never throws and resolves to the notification, or `null` when skipped (duplicate, muted, recipient not in the org).

Part 8 (realtime): subscribe instead of calling sockets from here —
`require('../notifications/notification.events').on('created', (n) => /* push to user n.userId */)`.
Emitted after the row is persisted; listener errors are isolated.

## Part 8 integration
**Transactions.** `notify(userId, type, payload, { tx })` accepts a Prisma transaction client. All reads and the insert use it (so rows created earlier in the same transaction are visible), and it sends **no email and emits no event** — the commit has not happened yet. Duplicates resolve to `null` via `ON CONFLICT DO NOTHING` (a caught unique-violation would abort the transaction). Skips (non-member, muted) resolve to `null`; a real DB error is rethrown so the caller's transaction rolls back. After commit, call `notifications.dispatch(notification)` (e.g. from the outbox worker) to emit the `created` event and send the email. `dispatch` is at-least-once: nothing records that an email was already sent. Without `tx`, behaviour is unchanged.

**Comment realtime.** `comment.service.js` no longer emits directly. The comment and an `OutboxEvent` row are written in one transaction: `type = 'comment:created'`, `payload = { organizationId, issueId, comment }` (JSON-safe). The event shape is built in one function, `commentCreatedEvent` in `comment.service.js` — adjust it there if the outbox worker expects a different format.
