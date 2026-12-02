# Architecture (backend)

Layers per module: routes -> controller -> service -> repository (Prisma). Policies hold permission rules.

## Multi-tenancy
All tenant resources live under `/api/organizations/:orgId/...`. `authorizeOrganization(minRole)` verifies membership
(404 for non-members) and sets `req.org` / `req.membership`. Every query is scoped by `organizationId`; assignees and
labels are validated to belong to the same org. `Issue.organizationId` is denormalised for scoped queries.

## Auth
Short-lived JWT access token (Authorization: Bearer) + rotating refresh token (httpOnly cookie, only SHA-256 hash stored).
Reusing a rotated token revokes all of the user's sessions. Password reset revokes all sessions.
Email verification and reset tokens are hashed and single-use. Emails go to a BullMQ queue (logged to console without Redis).

## Roles
OWNER > ADMIN > MEMBER > VIEWER. Admins cannot grant OWNER or modify other admins/owners. An org always keeps >= 1 owner.

## Status
Implemented: auth, users, organizations, members, invitations, projects, issues (+kanban positions), comments + mentions,
labels, activity, notifications (in-app), analytics (cached), Socket.IO org rooms.
GitHub App installation, webhook processing (pull requests + commits), PR linking and the transactional outbox + realtime
bridge are implemented (docs/github-integration.md, docs/part8-webhooks-realtime.md).
Still stubs: the email delivery worker (emails are logged to the API console) and `jobs/notification.worker.js`.
