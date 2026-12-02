# DevCollab merge report

## Base used (read this first)
`DevCollab-complete(1).zip` and `github-integration-patch.zip` were **not among the supplied files**. The Part 1 v2 ZIP
(`DevCollab-part1-database-v2`) is a complete project tree (client, server, docker, CI), so it was used as the base. Part 10's own
report states its baseline already contained the GitHub integration patch, and Part 7 applies cleanly to this base, so the patch
content is covered by Parts 7/8; it was not re-applied. If your real original has files that Part 1 v2 lacks, diff the two trees.

## Parts merged (in order)
| Part | How | Result |
|---|---|---|
| 1 Database v2 | base | schema + 3 migrations |
| 2 Auth/users | files copied | no conflicts |
| 3 Organizations | files copied | 1 test-helper name clash with Part 5 |
| 4 Projects/labels | files copied | no conflicts |
| 5 Issues/kanban/analytics | files copied | test helper renamed |
| 6 Comments/notifications | files copied; schema ported by hand | migration SQL rewritten |
| 7 GitHub install | `part7-github-installation.patch` applied (clean) | byte-identical to Part 7's shipped files |
| 8 Webhooks/realtime | files copied (no overlaps) | seams fixed (below) |
| 9 Frontend core | files copied | the 3 outside-scope fixes preserved |
| 10 Frontend integrations | files copied; 3 overlapping files resolved by hand | type errors fixed |

## Conflicts and how they were resolved
1. **`server/tests/helpers/fakePrisma.js`** was shipped by both Part 3 and Part 5 with unrelated APIs. Part 3's kept its path; Part 5's is now `fakeIssuesPrisma.js` (one `require` changed in `issue.service.test.js`).
2. **Part 6 `schema.prisma`** was built on the old schema and would have dropped Part 1 v2's tables. Part 1 v2 stays authoritative; only Part 6's additions were ported (`Notification.organizationId`, `dedupeKey`, `NotificationPreference`, back-relations). Part 6's reference SQL was not used (it would duplicate an index that Part 1's migration already creates); a new migration `20261202000100_notifications_org_dedupe_preferences` replaces it.
3. **Part 6 comments -> Part 8 outbox**: Part 6 writes `OutboxEvent type='comment:created'`, which Part 8's dispatcher had no handler for (it would have dead-lettered every comment event). Added a `comment:created` handler in `outbox.handlers.js` that publishes `{issueId, comment}` to the org room (same body the old direct emit sent).
4. **Part 6 notifications -> Part 8 PR handler**: Part 8 wrote `PR_MERGED` rows with raw `tx.notification.createMany` (no tenant check, preferences, dedupe key or organizationId). It now calls Part 6's transaction-aware `notify(..., { tx, organizationId, dedupeKey })` and enqueues a `notification.dispatch` outbox event so email/`created` event run only after commit. Part 8's test stubs `notify` at the boundary and asserts the dispatch events.
5. **Part 9 vs Part 10** (the Part 10 patch fails on 3 hunks after Part 9): `input.tsx` -> Part 10's version (superset of Part 9's `Field` fix); `SettingsPage.tsx` and `ProjectSettingsPage.tsx` -> Part 9's version (already has the `onError` handlers Part 10 added, with better messages). `axios.ts` and `globals.css` are Part 9's, untouched by Part 10.
6. **Part 10 `ConfirmDialog`** typed `onConfirm` as `Promise<unknown> | void`, which broke 3 existing callers (`cond && mutation.mutateAsync()`); widened to `() => unknown`.
7. **`vite.config.ts` imports `node:url` without `@types/node`**: `tsc --noEmit` (the first half of `npm run build` and the Docker client build) failed. Pre-existing in the base. Added `@types/node` and `"node"` to tsconfig `types`.
8. **Docker**: removed `ALLOW_DB_PUSH` from compose (Part 10 said to once a migration exists); entrypoint still guards the empty-migrations case. Docs updated.
9. **Client realtime**: added the `pullRequest:updated` socket listener (Part 8 emits it, nothing listened), `COMMITS_PUSHED`/`GITHUB_DISCONNECTED` activity text, Part 7's `invalid_state`/`suspended` callback messages, and the notification link now reads the API's top-level `organizationId`.
10. Small robustness fix: `webhook.pipeline.test.js` (real-DB, opt-in) crashed collection without a generated Prisma client even when skipped; it now registers a skipped test.
11. Generated `client/package-lock.json` (Part 10's CI requires it and it could not be produced offline there).

## Files
120 added, 114 modified, 0 deleted relative to the base (counts include the generated lockfile and docs).
Hand-edited by the merge (beyond copying parts): `server/prisma/schema.prisma`, new migration
`20261202000100_*`, `outbox.handlers.js`, `outbox/index.js`, `pullRequest.service.js`, `webhook.pullRequest.test.js`,
`tests/support/fakePrisma.js` (one unique key), `outbox.test.js` (+2 tests), `webhook.pipeline.test.js`, `ConfirmDialog.tsx`,
`tsconfig.json`, `client/package.json`/lock, `useSocket.ts`, `socket.ts`, `formatters.ts`, `GitHubPage.tsx`,
`notificationLink.ts` (+test), `user.types.ts`, `docker-compose.yml`, `README.md`, `docs/*`, `server/.env.example`.

## Checks actually run
| Check | Result |
|---|---|
| Server Jest (`--runInBand`) | **646 passed**, 1 skipped (real-DB pipeline test, needs `PART8_DB_TESTS=1`), 51 suites |
| Client `tsc --noEmit` / e2e `tsc` | pass / pass |
| Client Vitest | **57 passed** |
| Client `npm run build` (tsc + vite) | pass |
| Schema validity (Prisma's own schema parser, WASM) | valid |
| All 4 migrations applied in order on **real Postgres 16** | pass; 21 tables; every model's columns, uniques, indexes and all 31 FKs match `schema.prisma` |
| 486 relative `require`s across `server/` | 0 missing |
| Express app loaded (Prisma stubbed): route table | 71 routes, 0 duplicates |
| Client API paths vs server routes; response shapes of users, orgs, members, invitations, projects, issues, activity, analytics, github, notifications | match |
| Third-party requires vs `package.json` | all declared |
| `npm ci --omit=dev` keeps the Prisma CLI (needed by `migrate deploy` in the image) | yes |
| Compose and CI YAML parse; entrypoint `sh -n` | pass |

## NOT verified (be aware)
- **`prisma generate` / `prisma migrate` / a real Prisma client**: the engine download is blocked in this sandbox. Part 8's real-Postgres pipeline test (advisory locks, claim CAS) and `db:seed` were therefore **not run**.
- **No end-to-end run**: Playwright specs only type-check; the API was never started against a database.
- **Docker**: `docker compose config/build/up` not run (no Docker).
- **GitHub** (App, OAuth, real webhooks) and **Redis/BullMQ** behaviour: not exercised; unit tests use fakes.
- E2E specs depend on seed data and selectors Part 10 could only check against source; expect small selector tweaks on first run.

## Remaining issues / known limitations
- Base ZIP and `github-integration-patch.zip` missing (see top).
- Email is only logged (no SMTP); invitation links come from the API log. Notifications are polled every 30 s; nothing subscribes to the notification `created` event yet.
- No commit list UI (commits appear as `COMMITS_PUSHED` activity). Editing a comment does not notify newly added mentions.
- Part 6's `docs/part6-migration.sql` was intentionally not included (superseded).
