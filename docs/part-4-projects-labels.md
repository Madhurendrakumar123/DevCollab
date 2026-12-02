# Part 4 — Projects and Labels

Scope: `server/src/modules/projects/`, `server/src/modules/labels/`, project/label policies and tests.
No Prisma schema change, no client change, no file owned by another part was modified.

## Access model (enforced)

`ProjectMember` has no role column, so **organization role is the only access dimension**. Project membership is a
roster; every org member can still view every project of their org (matches the UI copy in ProjectSettingsPage).

| Action | Min. org role | Source of truth |
|---|---|---|
| list / view project, list project members | VIEWER | `policies/project.policy.js` `MIN_ROLE` |
| create / update / archive / restore / delete project, add / remove project member | ADMIN | same |
| list / view labels | VIEWER | `policies/label.policy.js` `MIN_ROLE` |
| create label | MEMBER | same |
| edit / delete label | ADMIN | same |

* Routes pass `MIN_ROLE.*` to the existing `authorizeOrganization()`; the predicates (`canUpdate`, …) are built from the same table so they cannot drift. 403 is returned **before** body validation.
* Non-members get 404 (existing behaviour of `authorizeOrganization`). A project or label id from another org is a 404; every repository query/mutation is scoped by `organizationId` (`update`/`delete` use `where: { id, organizationId }`).
* Archived projects are read-only: field edits, member changes and **issue writes under `/projects/:id/issues`** return 409 `CONFLICT`. A request that sets `status: "ACTIVE"` (or `POST …/restore`) restores it.

## API (all under `/api/organizations/:orgId`)

| Endpoint | Role | Notes |
|---|---|---|
| `GET /projects` | VIEWER | **Unchanged default: bare array incl. archived.** New optional query: `status` (ACTIVE\|ARCHIVED), `q` (name/key, case-insensitive), `sort` (name\|createdAt\|updatedAt\|deadline), `order`, `page`, `limit` (≤100). If `page` or `limit` is present the response becomes `{ items, total, page, limit }`. Invalid values → 400. |
| `POST /projects` | ADMIN | Duplicate key → 409 `A project with key X already exists…`. `organizationId`/`status` in the body are ignored. |
| `GET /projects/:projectId` | VIEWER | Existing fields **plus** `progress`, `completedIssues`, `issuesByStatus`, `_count`. |
| `PATCH /projects/:projectId` | ADMIN | name, description, deadline, status. Empty body → 400. Key is immutable. Archived → 409 unless restoring. |
| `POST /projects/:projectId/archive` · `/restore` | ADMIN | **New.** Idempotent. `PATCH {status}` keeps working. |
| `DELETE /projects/:projectId` | ADMIN | Unchanged behaviour (cascades to issues); now logs `DELETED` activity. |
| `GET /projects/:projectId/members` | VIEWER | Unchanged shape. |
| `POST /projects/:projectId/members` | ADMIN | Foreign membership → 400 (unchanged), duplicate → 409, archived → 409. Response now includes `membership.user`. |
| `DELETE /projects/:projectId/members/:membershipId` | ADMIN | Now 404 if not a member (was silent 204); archived → 409. |
| `GET /labels` | VIEWER | **Unchanged default: bare array.** Optional `q`, `withCounts=true` (adds `_count.issues`), `page`, `limit` (≤100 → envelope). |
| `GET /labels/:labelId` | VIEWER | **New.** 404 for other orgs' labels. |
| `POST /labels` | MEMBER | Case-insensitive duplicate name → 409. |
| `PATCH /labels/:labelId` | ADMIN | Returns `{ ok: true, label }` (`ok` kept for the current client). Empty body → 400; rename onto existing name → 409. |
| `DELETE /labels/:labelId` | ADMIN | 404 for other orgs' labels; issue links cascade. |

Activity entries now written for projects: `CREATED` (existing), `UPDATED {fields}` (members changes use `fields: ["members"]`), `ARCHIVED`, `RESTORED`, `DELETED`. The current client formatter renders the new ones through its default branch ("archived", "restored"). No activity is written for labels because the client formatter would describe them as issues.

Exported for other modules: `labels/label.service.assertBelongToOrg(orgId, labelIds)` and `policies/project.policy.isWritable(project)`.

## Behaviour changes to be aware of
1. Archived projects are now read-only (see above) — previously nothing stopped edits/issue creation.
2. `DELETE …/members/:id` returns 404 instead of 204 when the person is not on the project.
3. Label update response gained `label`; project member add response gained `membership`.
4. Label names are unique case-insensitively (previously case-sensitive via the DB index only).

## Database changes
**None required.** Everything works on the current schema. Proposals for **Part 1** (not applied):

```prisma
enum ProjectRole { LEAD MEMBER VIEWER }          // align naming/semantics with Part 3
enum ProjectVisibility { ORGANIZATION PRIVATE }

model Project {
  visibility  ProjectVisibility @default(ORGANIZATION)   // needed for private projects
  archivedAt  DateTime?                                   // when archived (status already exists)
  createdById String?                                     // User, onDelete: SetNull
  settings    Json              @default("{}")            // "project settings" beyond name/description/deadline
  @@index([organizationId, status])
}
model ProjectMember {
  role      ProjectRole @default(MEMBER)                  // per-project role
  addedById String?
  createdAt DateTime    @default(now())
  @@index([membershipId])
}
model Label {
  description String?
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt
}
```
Raw-SQL migration for DB-level case-insensitive uniqueness: `CREATE UNIQUE INDEX "Label_organizationId_lower_name_key" ON "Label" ("organizationId", lower("name"));`

DB-level tenant guarantee for "labels cannot cross organizations" (today enforced only in application code, `issue.service.validateRefs`): add `@@unique([id, organizationId])` on `Project`, `Label`, and `Issue`; add `organizationId` to `IssueLabel` with composite FKs `(issueId, organizationId) → Issue` and `(labelId, organizationId) → Label`. Note `prisma/migrations` is empty in the ZIP, so the project appears to use `db push`; Part 1 should decide.
If `ProjectMember.role`/`visibility` are adopted, `project.policy.js` is the single place to extend (add a project-role dimension to `MIN_ROLE`/predicates) and `repository.list` must filter private projects by membership.

## Requests to other parts (not implemented by me)
* **Issues part:** `PATCH/DELETE /organizations/:orgId/issues/:issueId` (org router) do not go through the project router, so they can still modify issues of an archived project. Load the issue's project and call `projectPolicy.isWritable(project)`. Also `issue.service.validateRefs` can reuse `labelService.assertBelongToOrg`.
* **Part 3 (roles / shared middleware):** confirm the OWNER > ADMIN > MEMBER > VIEWER mapping above; decide if `authorizeProject` should become the shared place for the archived check.
* **Docs owner:** merge the API table above into `docs/api-documentation.md`.
* **Client owner (optional):** `describeActivity` could add `ARCHIVED`/`RESTORED`; `ProjectSettingsPage` could use the new archive/restore endpoints and disable the General form when archived (it currently works but would now show a 409 toast on save for an archived project).

## Environment variables
None new.

## Tests
New files (Jest, repo conventions): `tests/unit/{project.policy,label.policy,projectLabel.validation,project.service,label.service}.test.js`, `tests/integration/projectsLabels.routes.test.js` (mini Express app mounting the real routers; only the Prisma wrapper and the issues router are mocked; auth is faked).
Run: `cd server && npm test`.

**What was actually run:** the sandbox has no network, so Jest, Express, Supertest and Prisma could not be installed. I executed these six files plus the existing `policies.test.js` with a throw-away local harness that emulates the used subset of Jest/Express/Supertest (real `zod` 3.25.76, real project code). Result: 5+2+10+18+11+27 = **73 tests passed, 0 failed**, existing `policies.test.js` 4/4. Seven deliberate regressions (dropping org scoping, letting VIEWER delete, making archived editable, etc.) were each caught by the tests. **Not verified:** a run under real Jest/Supertest, the full app (`src/app.js`, real JWT `authenticate`), any Prisma query against PostgreSQL, the client build, Vitest/Playwright, Docker.

## Known limitations
* No per-project roles / private projects without the schema change above.
* Prisma constructs I could not execute: `where: { id, organizationId }` on `update`/`delete` (Prisma ≥5, project uses ^5.22), `orderBy: { deadline: { sort, nulls } }`, relation filter `project: { organizationId }` on `projectMember`.
* Label uniqueness check is check-then-write; the DB's case-sensitive unique index backs it, so a concurrent case-variant race can still produce two labels.
* Project delete is still a hard delete that cascades to issues (ADMIN). Consider OWNER-only or "must be archived first" — product decision, not changed.
* Unpaginated list defaults are kept for client compatibility; large orgs should switch the client to `page`/`limit`.
* `authorizeProject` is a shared file and re-queries the project; `GET /projects/:id` therefore does one extra lookup for counts.

## Merging
1. Copy the files from `devcollab-part4-patch.zip` over the project root (all paths are relative to the repo root; 2 new source files (label.policy, label.validation), 10 modified source files, 6 new tests, this doc). Or `git apply part4.diff`.
2. No `npm install`, no migration, no env changes.
3. `cd server && npm test`, then manually smoke-test against the seeded DB (owner@devcollab.dev / dev@devcollab.dev): create/archive/restore a project, add/remove a member, create a duplicate label.
4. Resolve the cross-part requests above.
