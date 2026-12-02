# Part 7 — GitHub App installation & repository connection

## Merge
Copy the files under `server/` over the project (same paths), or `cd DevCollab && patch -p1 < part7-github-installation.patch`.
No new dependencies. No Prisma schema/migration change. No change to files owned by other parts.

## File-name mapping (no duplicates created)
The brief lists `github.sync.js` and `github.callback.routes.js`; the project already has the sync logic in
`githubSync.service.js` and the public callback is mounted in `routes/index.js` (not owned by Part 7), so those were
extended in place rather than duplicated. New file: `github.state.js`.

## Changes
- github.state.js (new): HS256 state, org+user bound, 10 min, random `jti`, SINGLE USE (Redis SET NX only; REDIS_URL is now REQUIRED for the install callback; no in-memory fallback; missing/unavailable/timeout (2 s) Redis -> AppError 503 GITHUB_STATE_STORE_UNAVAILABLE and the callback redirects with ?github=error).
- githubApp.service.js: delegates to github.state; adds `consumeState`, `isSuspended`.
- github.service.js: callback consumes state, validates query (zod), rejects suspended installations, initial-sync failure no longer fails the connect, activity for connect/disconnect/repo link/unlink; `syncAll` is per-installation (suspended / uninstalled / failing ones don't block others; a 404 is only treated as "uninstalled" after GitHub confirms it via the App JWT); `updateRepository`/`disconnect` take `actorId`.
- githubSync.service.js: sync never deletes on an incomplete listing (previous 2000-repo cap would have deleted real repos), chunked transactional upserts, never touches `projectId`, concurrent syncs of one installation share one run; webhook handlers: `suspend` (keep data, drop token), `unsuspend` (re-sync), `deleted` (transactional removal), removal scoped to the installation.
- githubClient.js: classified errors (GITHUB_RATE_LIMITED 503, GITHUB_INSTALLATION_SUSPENDED 409, GITHUB_NOT_FOUND 404, GITHUB_ERROR/UNREACHABLE 502), one retry for GET on 5xx/network, in-flight token de-dup, early-revoked token (401) evicted + retried once, `evictInstallationToken`, `listInstallationRepos` now returns `{ repositories, complete }` (cap 5000).
- controller/routes: `:repoId` / `:installationId` param validation (passthrough keeps `:orgId`).

## API
- GET /api/github/callback (public): state single-use; new redirect results `invalid_state`, `suspended` (client maps unknown values to its generic error).
- POST /organizations/:orgId/github/sync: response keeps `{synced, removed}` and adds `installations:[{id, githubInstallationId, accountLogin, status: ok|suspended|removed|error, synced?, removed?, complete?}]`.
- PATCH /repositories/:repoId, DELETE /installations/:installationId: stricter param validation; now write activity.
- Other endpoints unchanged.

## Cross-part notes
- Part 8 (webhooks): `webhook.service.js` already routes `installation` / `installation_repositories` to `githubSync.service`; `suspend`/`unsuspend` need no change there. Payload-level sync handlers are owned here.
- Optional schema change (Part owning Prisma): `GithubInstallation.suspendedAt DateTime?` would let the UI show suspension; today suspension is detected at sync time.
- Optional client change: add `suspended`, `invalid_state` to RESULTS in GitHubPage.tsx; add GITHUB_DISCONNECTED / GITHUB_REPOSITORY_(UN)LINKED labels in formatters.ts (they already fall back to a readable default).
- Optional `routes/index.js`: nothing required.

## Env
No new variables. Existing: GITHUB_APP_ID, GITHUB_APP_PRIVATE_KEY, GITHUB_APP_SLUG, GITHUB_WEBHOOK_SECRET, GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET (required in production for ownership check), REDIS_URL (required for the GitHub install callback).

## Limitations
- Without Redis the install callback is rejected (by design). Sync de-dup is still per-process.
- Removing a repository (sync or webhook) deletes its stored pull requests (existing cascade) and its project link.
- Suspension is not persisted (no schema field).
- Tests were run under an offline Jest-compatible shim (see report), not real Jest; integration tests (supertest) were not run.
