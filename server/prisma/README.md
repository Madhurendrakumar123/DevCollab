# Database (PostgreSQL + Prisma)

Owner of `schema.prisma`, `migrations/` and `seed.js`. Other areas must not edit these; propose changes in the
section at the bottom instead.

## Setup (fresh database)

```bash
# 1. PostgreSQL (docker-compose from the repo root, or any Postgres 14+)
docker compose up -d postgres
# 2. server/.env  -> DATABASE_URL=postgresql://devcollab:devcollab@localhost:5432/devcollab?schema=public
cd server && npm install
npm run db:generate        # prisma generate
npm run db:deploy          # prisma migrate deploy  (applies every migration; use this in CI/staging/prod)
npm run db:seed            # development data (idempotent)
```

## Commands

| Task | Command |
| --- | --- |
| Apply migrations (non-interactive) | `npm run db:deploy` |
| Create a migration after editing the schema (dev only) | `npx prisma migrate dev --name <change>` |
| Validate schema | `npx prisma validate` |
| Regenerate client | `npm run db:generate` |
| Check schema/migration drift | `npx prisma migrate diff --from-migrations prisma/migrations --to-schema-datamodel prisma/schema.prisma --shadow-database-url <empty-db-url> --exit-code` |
| Reset dev DB (DESTROYS DATA) | `npx prisma migrate reset` (re-runs migrations and seed) |
| Browse data | `npx prisma studio` |

Never edit an applied migration; add a new one. Never run `migrate dev` / `migrate reset` against production.

## Seed data (`npm run db:seed`)

Password for every user: `Password123!`. The seed refuses to run when `NODE_ENV=production`
(override: `SEED_ALLOW_PRODUCTION=true`).

| Org | User | Role |
| --- | --- | --- |
| acme | owner@devcollab.dev | OWNER |
| acme | admin@devcollab.dev | ADMIN |
| acme | dev@devcollab.dev | MEMBER |
| acme | viewer@devcollab.dev | VIEWER |
| globex | other@devcollab.dev | OWNER (not in acme - use for cross-tenant isolation checks) |

Also seeded: projects DEV/WEB (acme) and SEC (globex), labels, issues with branch names, comments,
a pending invitation, notifications, activity rows, and a fake GitHub installation (`1000001`) ->
repository `acme-inc/platform` -> pull request #1 linked to DEV-2.

## Tenant model

`Organization` is the tenant root. Every tenant table cascades from it: Membership, Invitation, Project, Issue
(denormalised `organizationId`, now an enforced FK), Label, Repository, GithubInstallation, Activity.
`GithubInstallation.installationId` is globally unique, so one installation maps to exactly one organization;
`Repository.installationId` is an FK to it (cascade).
User-scoped tables (Session, AuthToken, Notification) cascade from User. `OutboxEvent` is global.

## Part 8 additions (migration `20261202000000_webhooks_commits_outbox_state`)

Adds `WebhookDelivery` (+`WebhookDeliveryStatus` enum), `Commit`, `PullRequest.githubUpdatedAt` and the retry/lease/dead-letter columns on `OutboxEvent`. Additive only. Spec: `docs/part8-webhooks-realtime.md`.
The earlier "Known gaps" item 1 (missing `WebhookDelivery`/`Commit`) is resolved.

## Known gaps / proposed changes (not applied)

1. **`WebhookDelivery` and `Commit` models do not exist.** Webhook de-duplication relies only on the BullMQ
   `jobId` (and is absent in the no-Redis inline mode). Proposal: `WebhookDelivery { id, deliveryId @unique, installationId BigInt?, event, action?, status, receivedAt, processedAt?, error? }`
   (+ `@@index([status, receivedAt])`) for durable idempotency, and `Commit { id, repositoryId -> Repository, sha, message, authorLogin?, committedAt, pullRequestId? ; @@unique([repositoryId, sha]) }`
   if commit history is to be stored. Needs the GitHub part to consume them first.
2. **Cross-row tenant consistency is not DB-enforced**: `Issue.organizationId` vs `Project.organizationId`,
   `Repository.projectId` and `PullRequest.issueId` vs the repository's organization. Options: composite unique
   `Project(id, organizationId)` + composite FKs. Until then services must always derive the tenant from the project/installation.
3. `AuthToken.type` and `Notification.type`/`Activity.entityType` are free-form strings; converting to enums
   would require a data migration and coordinated code changes.
4. Issue `reporterId` / Comment `authorId` use the default `Restrict` - users with authored content cannot be hard-deleted.
5. `Session`/`AuthToken` expired rows are indexed on `expiresAt` for cleanup, but no cleanup job exists (auth/jobs part).
