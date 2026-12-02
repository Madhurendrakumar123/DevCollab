# Part 8: webhooks, pull requests, commits and realtime delivery

> **Merge note:** the schema changes described in this section are already part of the merged project (Part 1 v2:
> migration `20261202000000_webhooks_commits_outbox_state`), and the notification and comment seams listed under
> "Changes needed outside Part 8" items 2 and 4 are resolved in the merge (see `docs/MERGE-REPORT.md`).

## READ FIRST: schema changes are required (owner: Part 1)

This part persists deliveries, tracks outbox retries and stores commits. None of that is possible with the current
`schema.prisma`, and Part 8 does **not** edit the schema. The code in this patch expects the changes below.
**Merge Part 1's migration before (or together with) this patch**; otherwise the webhook endpoint answers 503
("could not persist delivery") because `prisma.webhookDelivery` does not exist. Existing features are unaffected until then,
except that the `/api/github/webhooks` endpoint cannot accept deliveries.

The Prisma blocks below were written by hand and have **not** been run through `prisma validate` / `prisma migrate`
(Prisma could not be installed where this was built). Generate the SQL with `prisma migrate dev --create-only` and review it.

```prisma
enum WebhookDeliveryStatus { RECEIVED PROCESSING PROCESSED RETRY FAILED IGNORED }

// NEW. One row per X-GitHub-Delivery. UNIQUE(deliveryId) is the idempotency key.
model WebhookDelivery {
  id             String                @id @default(cuid())
  deliveryId     String                @unique
  event          String
  action         String?
  installationId BigInt?
  payload        Json
  payloadHash    String
  status         WebhookDeliveryStatus @default(RECEIVED)
  attempts       Int                   @default(0)
  nextAttemptAt  DateTime              @default(now())
  lockedAt       DateTime?
  lockedBy       String?
  lastError      String?
  result         Json?
  receivedAt     DateTime              @default(now())
  processedAt    DateTime?

  @@index([status, nextAttemptAt])
  @@index([status, receivedAt])
  @@index([installationId])
}

// NEW. Commits delivered by push events. UNIQUE(repositoryId, sha) makes ingestion idempotent.
model Commit {
  id          String   @id @default(cuid())
  repositoryId String
  issueId     String?
  sha         String
  message     String
  authorLogin String?
  authorName  String?
  committedAt DateTime
  url         String
  branchName  String?
  createdAt   DateTime @default(now())

  repository Repository @relation(fields: [repositoryId], references: [id], onDelete: Cascade)
  issue      Issue?     @relation(fields: [issueId], references: [id], onDelete: SetNull)

  @@unique([repositoryId, sha])
  @@index([issueId])
  @@index([repositoryId, committedAt])
}
// ...and add `commits Commit[]` to models Repository and Issue.

// MODIFIED: PullRequest gets GitHub's own pull_request.updated_at (our @updatedAt cannot be used for ordering).
//   githubUpdatedAt DateTime?

// MODIFIED: OutboxEvent gets retry / lease / dead-letter state. Existing columns are unchanged.
//   attempts    Int       @default(0)
//   availableAt DateTime  @default(now())   // not before (backoff)
//   lockedAt    DateTime?
//   lockedBy    String?
//   lastError   String?
//   failedAt    DateTime?                    // dead-lettered
//   (replace @@index([processedAt]) with @@index([processedAt, failedAt, availableAt]))
```

## How it works

```
GitHub --POST--> controller: HMAC over RAW body (401) -> header/JSON validation (400)
                 service:    INSERT WebhookDelivery (UNIQUE deliveryId)  [persist BEFORE processing; 503 if it fails]
                             duplicate? PROCESSED/IGNORED => 202 duplicate, nothing else
                             enqueue BullMQ job {deliveryId}  (no Redis => process inline)
BullMQ worker / sweeper -> processor.processDelivery(deliveryId)
   1. claim: compare-and-set updateMany (RECEIVED|RETRY due, or PROCESSING with an expired lease). One winner.
   2. ONE database transaction:
        advisory locks (pr:<repo>:<n> -> issue:<id>), handler writes (PR, issue CAS, activity, notification, commits),
        outbox rows (realtime + cache invalidation), and the fenced "mark PROCESSED".
      Lease lost => the mark matches 0 rows => the whole transaction rolls back.
   3. failure => RETRY with exponential backoff + jitter, then FAILED (dead letter) after WEBHOOK_MAX_ATTEMPTS.
outbox worker (polls) -> claim (CAS) -> publish OUTSIDE any transaction -> mark processed
   realtime.org      -> Redis PUBLISH  -> every API instance SUBSCRIBEs -> io.to("org:<id>").emit(...)
   cache.invalidate  -> cache.del
```

Guarantees: delivery is **at-least-once and idempotent**. Duplicate deliveries (same id) are rejected by the unique
constraint; replays under a new id are made harmless by state guards (stored-state checks, compare-and-set issue moves,
commit uniqueness), so no duplicate activity or notification appears. No Redis/Socket.IO/queue call happens inside a database transaction.

* **PR ordering**: MERGED is terminal; otherwise events older than the stored `pull_request.updated_at` are dropped
  (fixes "closed arrives after a later reopened"). Payloads with no timestamp fall back to the old state-only rule.
* **Linking**: branch name, then title, then `closes|fixes|resolves KEY-n` in the body; keys only count for projects of the
  *installation's own organization*. A PR keeps its first link. A PR that becomes linked while OPEN (title edited) is treated as just opened.
* **Commits** (`push`): stored once per (repository, sha); linked by message key, falling back to the branch's issue; one `COMMITS_PUSHED`
  activity per issue per push (only for commits not seen before). A Todo issue with new commits or a new branch moves to In Progress.
  Commits never move any other status, and closing keywords in commit messages do **not** close issues.
* **Realtime**: `pullRequest:updated` is new (the client does not listen yet). Existing `issue:updated` is still emitted so open boards refresh.

## Environment variables (all optional; defaults shown)

| Variable | Default | Meaning |
|---|---|---|
| `GITHUB_WEBHOOK_SECRET` | none | Required. Without it every webhook is rejected with 401. |
| `REDIS_URL` | none | Enables BullMQ + the cross-process realtime bridge. Without it: inline processing and local emit (single process only). |
| `REALTIME_CHANNEL` | `devcollab:realtime` | Redis pub/sub channel. |
| `REALTIME_PUBLISH_TIMEOUT_MS` | `5000` | Publish timeout (an unreachable Redis fails fast so the outbox retries). |
| `WEBHOOK_MAX_ATTEMPTS` | `8` | Attempts before FAILED. |
| `WEBHOOK_BACKOFF_BASE_MS` / `_CAP_MS` | `5000` / `900000` | Retry backoff (x2 per attempt, +-20% jitter). |
| `WEBHOOK_LEASE_MS` | `300000` | A PROCESSING claim older than this is treated as a crashed worker. Keep above the transaction timeout. |
| `WEBHOOK_SWEEP_MS` / `_SWEEP_GRACE_MS` | `15000` / `30000` | Recovery sweeper interval / head start given to the queue. |
| `WEBHOOK_CONCURRENCY` | `1` | BullMQ concurrency (safe >1 thanks to advisory locks; verify on real Postgres first). |
| `WEBHOOK_TX_TIMEOUT_MS` | `20000` | Interactive transaction timeout. |
| `WEBHOOK_RETENTION_DAYS` | `30` | PROCESSED/IGNORED deliveries older than this are purged hourly (FAILED rows are kept). |
| `OUTBOX_POLL_MS` / `_BATCH_SIZE` | `1000` / `50` | Poller. |
| `OUTBOX_MAX_ATTEMPTS` | `10` | Then dead-lettered (`failedAt`). |
| `OUTBOX_LEASE_MS` | `60000` | Claim lease. |
| `OUTBOX_BACKOFF_BASE_MS` / `_CAP_MS` | `2000` / `300000` | Retry backoff. |
| `OUTBOX_RETENTION_DAYS` | `7` | Processed rows purged hourly. |

They are read straight from `process.env` in two small `*.config.js` files. Part 1 may fold them into `config/env.js`.

## Operations

```sql
SELECT "deliveryId", event, action, attempts, "lastError", "receivedAt" FROM "WebhookDelivery" WHERE status = 'FAILED' ORDER BY "receivedAt" DESC;
SELECT id, type, attempts, "lastError" FROM "OutboxEvent" WHERE "failedAt" IS NOT NULL;
```
Revive a dead-lettered delivery: press **Redeliver** in the GitHub App UI (same delivery id revives it), or
`node -e "require('./src/modules/github/webhook.repository').requeue('<deliveryId>').then(console.log)"` from `server/`.
Revive an outbox row: `UPDATE "OutboxEvent" SET "failedAt" = NULL, attempts = 0, "availableAt" = now() WHERE id = '...';`

## Changes needed outside Part 8 (documented, not implemented)

1. **Part 1**: the schema above (blocking); optionally move the env vars into `config/env.js`.
2. **Notifications owner**: `notification.service.notify(userId, type, payload, db)` should accept a transaction client. Until then the
   PR handler writes `PR_MERGED` with `tx.notification.createMany(...)` directly (see comment in `pullRequest.service.js`).
3. **Client owner**: listen for `pullRequest:updated` in `useSocket.ts`/`socket.ts` (invalidate the GitHub PR list); render `COMMITS_PUSHED` in
   `describeActivity` (`utils/formatters.ts`); optionally list `Commit` rows on the issue page (needs an issues API change).
4. **Issues/comments owners**: these still use the direct, in-process `emitToOrg` after commit. That works in the API process but is lost on a crash
   between commit and emit. Moving them to `outbox.enqueue(tx, outbox.realtime(...))` gives them the same guarantees.
5. **GitHub docs owner**: `docs/github-integration.md` still says "Commit-level tracking" is not implemented and "enqueues a BullMQ job (jobId = delivery id)".
6. **Also subscribe the GitHub App to** the `Push` event (already listed) and `Pull request`. Webhook content type must be `application/json`.
7. `githubSync.service` (installation events) uses the global Prisma client; it is idempotent and therefore run outside the transaction.

## Known limitations

* **Verified only against an in-memory Prisma fake and stubbed BullMQ/Redis**, not real Postgres/Redis/BullMQ (none available when this was built).
  The advisory-lock SQL (`pg_advisory_xact_lock(hashtextextended(...))`), the real Prisma `updateMany` CAS semantics, and BullMQ behaviour are unverified.
  `tests/integration/webhook.pipeline.test.js` is provided for that (run with `PART8_DB_TESTS=1`); it has **not** been executed.
* GitHub's `updated_at` has 1-second resolution: two conflicting events for one PR within the same second resolve by arrival order.
* A push payload contains at most 20 commits (`commits` is truncated by GitHub); commits beyond that are not fetched (would need an API call).
* One issue per PR (and per commit): the first match wins. Multi-issue references are not modelled (unchanged from before).
* Realtime is at-least-once to Redis and best-effort to browsers (Redis pub/sub has no replay; clients refetch on reconnect). Events can be
  duplicated or, after retries, arrive out of order; consumers must treat them as invalidation hints (the client already does).
  A publish with zero subscribers counts as delivered.
* Outbox `issue:updated` events carry the issue snapshot at commit time (same shape as before); a delayed retry can therefore carry older data.
* Without Redis, a separate worker-only process cannot deliver realtime (it throws, the event stays pending); a single process works.
* `org:join` membership is checked at join time only (a removed member stays in the room until disconnect). Pre-existing; not changed.
* In-flight BullMQ jobs from the previous version (payload inside the job) are persisted on first run, with `payloadHash = 'legacy-job'`.
