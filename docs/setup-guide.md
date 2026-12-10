# Setup guide

## Prerequisites
Node 20+, Docker (for Postgres and Redis).

## Run with Docker
    docker compose up --build
    docker compose exec server node prisma/seed.js    # demo data: owner@devcollab.dev / Password123!

App on http://localhost:5173 (nginx proxies `/api` and `/socket.io`), API on http://localhost:4000, health at `/api/health`.
Compose waits for Postgres/Redis to be healthy and the API to answer `/api/health` before starting the web container.

> **Database schema:** the committed baseline migration in `server/prisma/migrations/` creates the complete schema
> on a fresh database. The server container applies it with `prisma migrate deploy` on start-up
> (see [deployment.md](deployment.md#database-migrations)).

## Run locally
    docker compose up postgres redis -d
    cd server && cp .env.example .env && npm ci
    npx prisma migrate deploy              # applies the committed migrations (use `migrate dev` when you change schema.prisma)
    npm run db:seed                        # owner@devcollab.dev / Password123!
    npm run dev

## Frontend (client/)
    cd client && npm ci                    # needs client/package-lock.json (see deployment.md#client-lockfile)
    npm run dev                            # http://localhost:5173
Vite proxies `/api` and `/socket.io` to `localhost:4000`, so the httpOnly refresh cookie stays same-origin.
Sign in with the seeded `owner@devcollab.dev` / `Password123!` (a second seeded user, `dev@devcollab.dev`, is a plain member).

## Tests
| Command | What it covers | Needs |
|---|---|---|
| `npm run server:test` | server unit + DB-free integration tests (Jest) | nothing running |
| `cd client && npm run typecheck` | TypeScript, app code and unit tests | `npm ci` |
| `cd client && npm run typecheck:e2e` | TypeScript, Playwright specs | `npm ci` |
| `cd client && npm test` | frontend unit tests (Vitest) | `npm ci` |
| `cd client && npm run test:e2e` | Playwright flows: auth, board, GitHub page, comments + mentions, notifications, members/invitations, analytics, organization/project settings | Postgres, Redis, API running, seeded DB, `npx playwright install chromium` |

The E2E specs run serially against one seeded database. They clean up after themselves where they can (invitations are
revoked, renamed organization/project fields are restored) but the comments and notifications they create stay behind, so
re-seed or use a throwaway database for a pristine run. Some specs mock a single API response with `page.route` to reach states the
seed cannot produce (GitHub pull requests, 5xx errors, an empty organization); everything else talks to the real API.
To test a running Docker stack instead of the Vite dev server: `E2E_BASE_URL=http://localhost:5173 npm run test:e2e`.

## Continuous integration
`.github/workflows/ci.yml` runs four jobs: `server` (Jest), `client` (typecheck, unit tests, build; installs with `npm ci`),
`e2e` (Postgres + Redis services, API, seed, Playwright) and `docker` (compose config, build, up --wait, health smoke test).
