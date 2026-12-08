# Deployment, environment and known limitations

## Topology
Browser -> nginx (`client` image, port 80) -> `/api/*` and `/socket.io/*` proxied to the Express API (port 4000) -> Postgres + Redis.
Serve the web container and the API behind **one origin**: the refresh token is an httpOnly cookie scoped to `/api/auth`, so a
cross-origin deployment needs `VITE_API_URL`, `VITE_SOCKET_URL`, a matching `CLIENT_URL` and `SameSite=None` cookies (not implemented).

## Production requirements
- **HTTPS.** With `NODE_ENV=production` the refresh cookie is `Secure`; over plain HTTP the browser drops it and users are signed
  out on every reload. Terminate TLS in front of nginx/the API (the API already sets `trust proxy`).
- **Real secrets.** `JWT_ACCESS_SECRET` (the schema accepts >= 16 chars, but in production `auth.config.js` requires >= 32 and rejects the `change-me` / `dev-only` placeholders, so the server refuses to start with the values from `.env.example`).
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
`client/package-lock.json` is committed and used by `npm ci` (CI and `docker/Dockerfile.client`). Regenerate it with `npm run client:lock` after changing client dependencies.

## Known limitations
**Backend features the UI cannot show (documented, not faked)**
- **Commits:** `push` events are stored (`Commit` model) and linked to issues, and show up as `COMMITS_PUSHED` activity, but there is no commit list in the UI or a commit API.
- **Notifications are per user, not per organization, and the payload has no `organizationId`.** The bell links to the issue in the organization you are currently viewing; a notification from another organization may open "not found". The UI already uses `payload.organizationId` when the API starts sending it.
- **Notifications are polled** every 30 s (plus refetch on socket events); the API does not push them.
- **Edited comments notify newly added mentions** (creation and edit both parse `@[userId]`; users mentioned before are not notified again).
- **Email is not delivered.** The worker prints invitation / verification / reset emails to the API console (`[email] ...`). Invitees cannot accept until you wire an SMTP/transactional provider into `server/src/jobs/email.worker.js`, or copy the link from the logs. The invitation API does not return the link, so the UI cannot offer "copy link".
- **No manual PR link/unlink** and no CI/review status from GitHub.
- **Analytics** are a snapshot (totals, workload, per-project progress); there is no time-series history endpoint, so no trend charts.
- Organization settings only support renaming (that is all `PATCH /organizations/:id` accepts); the slug is read-only.

**Frontend**
- The role-based hiding in the UI is a convenience; the API is the authority on every request.
- Specs were written against the seeded data (`owner@devcollab.dev`, `dev@devcollab.dev`, project `DEV`, 4 issues). Changing the seed requires updating `tests/e2e`.

## Docker Compose is a local stack
`docker-compose.yml` runs the API with `NODE_ENV=development` (set explicitly), default `devcollab/devcollab` database credentials, a placeholder JWT secret and plain HTTP. PostgreSQL and Redis are published on `127.0.0.1` only. It is not a production deployment: provide your own environment (`NODE_ENV=production`, real secrets, HTTPS, no published database ports).

## Realtime access revocation
Removing a member (or a member leaving) writes a `realtime.revoke` outbox row in the same transaction. The outbox worker publishes it (Redis channel when configured, otherwise the local Socket.IO server) and every API instance removes that user's sockets from the organization's room only. Delivery is at-least-once and idempotent, with up to about one outbox polling interval of delay (and longer while Redis is down).

Redis Pub/Sub itself is at-most-once: an instance whose subscription was down when the message was published never sees it, although the publish succeeded. As a safety net every instance reconciles **its own** sockets against the `Membership` table (`reconcileRooms` in `sockets/socket.js`): on every subscriber (re)connect and every `REALTIME_RECONCILE_INTERVAL_MS` (default 60000, `0` disables the timer). Sockets whose user has no membership are removed from that organization's room; a database error evicts nobody and is retried on the next run. Worst case a missed revocation therefore lasts until the next reconnect or timer tick. This is exercised by unit tests with simulated components only, not against a real Redis outage. Open sockets are otherwise authenticated only at handshake time; an access token that expires does not close an existing socket.
