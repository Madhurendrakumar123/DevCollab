# Deployment, environment and known limitations

## Topology
Browser -> nginx (`client` image, port 80) -> `/api/*` and `/socket.io/*` proxied to the Express API (port 4000) -> Postgres + Redis.
Serve the web container and the API behind **one origin**: the refresh token is an httpOnly cookie scoped to `/api/auth`, so a
cross-origin deployment needs `VITE_API_URL`, `VITE_SOCKET_URL`, a matching `CLIENT_URL` and `SameSite=None` cookies (not implemented).

## Production requirements
- **HTTPS.** With `NODE_ENV=production` the refresh cookie is `Secure`; over plain HTTP the browser drops it and users are signed
  out on every reload. Terminate TLS in front of nginx/the API (the API already sets `trust proxy`).
- **Real secrets.** `JWT_ACCESS_SECRET` (>= 16 chars; the server refuses to start in production with the dev default).
- **Redis.** Required for queues (email, GitHub webhooks, notifications) and the analytics cache. Without it the API falls back to inline processing and no cache.
- **A committed Prisma migration** (below).
- **An email provider.** See limitations.
- **WebSocket pass-through** for `/socket.io/` (the bundled nginx config does this).

## Environment variables
### Server (`server/.env`, see `server/.env.example`)
| Variable | Required | Default | Purpose |
|---|---|---|---|
| `NODE_ENV` | no | `development` | `production` turns on Secure cookies and the secret check |
| `PORT` | no | `4000` | API port |
| `CLIENT_URL` | prod | `http://localhost:5173` | CORS allow-list (comma separated). **Also used verbatim to build invitation links, so set exactly one origin.** |
| `DATABASE_URL` | yes | local Postgres | Prisma connection string |
| `REDIS_URL` | recommended | unset | Queues, cache |
| `JWT_ACCESS_SECRET` | prod | dev-only value | Access-token signing key |
| `JWT_ACCESS_TTL` / `REFRESH_TOKEN_TTL_DAYS` | no | `15m` / `30` | Token lifetimes |
| `GITHUB_APP_ID`, `GITHUB_APP_PRIVATE_KEY`, `GITHUB_APP_SLUG` | for "Connect GitHub" | unset | GitHub App; the UI disables Connect without them |
| `GITHUB_WEBHOOK_SECRET` | for webhooks | unset | HMAC secret for `POST /api/github/webhooks` |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | prod GitHub | unset | Verifies who owns an installation; without them the callback refuses to attach one |

### Container-only
| Variable | Where | Purpose |
|---|---|---|
| `ALLOW_DB_PUSH` | server container | Escape hatch only: `true` lets the entrypoint use `prisma db push` if `server/prisma/migrations` is ever empty. Not set in compose; migrations are committed. |
| `POSTGRES_*` | postgres service | Compose defaults: `devcollab` / `devcollab` / `devcollab` - change for anything shared |

### Client (`client/.env`)
| Variable | Default | Purpose |
|---|---|---|
| `VITE_API_URL` | empty -> `/api` | Only for cross-origin API hosting |
| `VITE_SOCKET_URL` | empty -> same origin | Only for cross-origin Socket.IO |

### Test-only
`E2E_BASE_URL`, `E2E_EMAIL`, `E2E_MEMBER_EMAIL`, `E2E_PASSWORD` (see setup guide).

## Database migrations
`server/prisma/migrations/` contains the committed history (Part 1 v2 + Part 6):

1. `20261130000000_init`
2. `20261130000100_tenant_integrity_and_indexes`
3. `20261202000000_webhooks_commits_outbox_state` (webhook deliveries, commits, outbox retry state, `PullRequest.githubUpdatedAt`)
4. `20261202000100_notifications_org_dedupe_preferences` (`Notification.organizationId` / `dedupeKey`, `NotificationPreference`)

The server image applies them automatically with `prisma migrate deploy`. When you change `schema.prisma`, create a new
migration with `cd server && npx prisma migrate dev --name <change>` and commit it. If the migrations folder were ever empty and
`ALLOW_DB_PUSH` is not `true`, the container exits with an explanatory error instead of starting against an empty database.

## Client lockfile
`client/package-lock.json` does not exist in the repository and could not be generated offline. Create and commit it once:

    npm run client:lock          # = npm --prefix client install --package-lock-only
    git add client/package-lock.json

CI (`npm ci`) fails with an explicit message until it is committed; the client Docker build falls back to `npm install` with a warning.

## Known limitations
**Backend features the UI cannot show (documented, not faked)**
- **Commits:** there is no commit model, webhook handling or API (only branch-creation `push` events are handled, and they record just the branch name), so the UI shows linked pull requests, branch names and development progress but no commit list.
- **Notifications are per user, not per organization, and the payload has no `organizationId`.** The bell links to the issue in the organization you are currently viewing; a notification from another organization may open "not found". The UI already uses `payload.organizationId` when the API starts sending it.
- **Notifications are polled** every 30 s (plus refetch on socket events); the API does not push them.
- **Edited comments do not notify new mentions** (only creation parses `@[userId]`).
- **Email is not delivered.** The worker prints invitation / verification / reset emails to the API console (`[email] ...`). Invitees cannot accept until you wire an SMTP/transactional provider into `server/src/jobs/email.worker.js`, or copy the link from the logs. The invitation API does not return the link, so the UI cannot offer "copy link".
- **No manual PR link/unlink** and no CI/review status from GitHub.
- **Analytics** are a snapshot (totals, workload, per-project progress); there is no time-series history endpoint, so no trend charts.
- Organization settings only support renaming (that is all `PATCH /organizations/:id` accepts); the slug is read-only.

**Frontend**
- The role-based hiding in the UI is a convenience; the API is the authority on every request.
- Specs were written against the seeded data (`owner@devcollab.dev`, `dev@devcollab.dev`, project `DEV`, 4 issues). Changing the seed requires updating `tests/e2e`.
