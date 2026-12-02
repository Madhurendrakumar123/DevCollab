# Part 3: Organizations, memberships and access control

## Request pipeline (tenant boundary)
`authenticate` -> `organizations.routes` -> **`router.use('/:orgId', authorizeOrg('VIEWER'))`** -> nested router -> per-route `authorizeOrg(minRole)`.

* The organization id comes **only** from the URL. Body/query `organizationId` is ignored.
* A membership row for `(req.user.id, :orgId)` must exist, otherwise **404** (never 403, so org existence can't be probed).
* The mount-level gate means *every* nested resource (projects, issues, labels, activity, analytics, github, ...) is closed to non-members even if a future route forgets its own `authorizeOrg`. Per-route calls reuse the lookup within the request (only if user *and* org match) and add the role check.
* `authorizeOrg('TYPO')` now throws at boot instead of silently denying everyone.

## Permission matrix (backend-enforced, `policies/organization.policy.js`)
| Action | Viewer | Member | Admin | Owner |
|---|:-:|:-:|:-:|:-:|
| View org, members, projects, issues | yes | yes | yes | yes |
| Leave the organization | yes | yes | yes | yes (not if last owner) |
| Rename org / list & create & revoke invitations | | | yes | yes |
| Invite as ADMIN / MEMBER / VIEWER | | | yes | yes |
| Invite as OWNER | never (invitations cannot mint owners) |||||
| Change role of MEMBER/VIEWER (to ADMIN, MEMBER, VIEWER) | | | yes | yes |
| Change role of ADMIN / OWNER, or grant OWNER | | | | yes |
| Remove MEMBER/VIEWER | | | yes | yes |
| Remove ADMIN / OWNER | | | | yes |
| Delete organization | | | | yes |

`canAssignRole` is **unchanged** (the client mirrors it in `client/src/utils/constants.ts` and `InviteDialog` states "Admins can invite up to ADMIN").

## Invariants
1. **An org always has >= 1 owner**: creator is OWNER in the same write; demote/leave/remove of an owner is refused when they are the last one. All membership mutations run in a transaction holding `SELECT ... FOR UPDATE` on the Organization row, so two owners demoting/removing each other concurrently cannot leave it ownerless.
2. The actor's role is **re-read inside that lock**, not taken from the request-time snapshot (a just-demoted admin cannot finish an in-flight escalation).
3. All membership/invitation reads **and writes** are scoped by `organizationId`; another tenant's membership/invitation id is simply "not found".
4. Invitations: secret 256-bit token (only SHA-256 stored), 7-day expiry, single use.

## Invitation lifecycle
`POST /organizations/:orgId/invitations` (ADMIN+) -> PENDING (+ email). Duplicate live invite for the same address -> 409. Existing member -> 409. If the email can't be queued the invitation is revoked and 502 `EMAIL_FAILED` returned.
`GET` lists only live (unexpired PENDING) invitations; stale ones are flipped to EXPIRED.
`DELETE /:invitationId` -> REVOKED (atomic PENDING->REVOKED; actor must be allowed to have created that role).
`POST /invitations/accept {token}` -> signed-in account whose **verified** email equals the invited email; membership insert and PENDING->ACCEPTED happen in one transaction (concurrent accepts: exactly one wins; a failed insert doesn't burn the invite). Existing members cannot use an invite to change their role (409). OWNER-role rows can never be redeemed.
Behaviour change: unverified accounts get 403 `EMAIL_NOT_VERIFIED` (constant `REQUIRE_VERIFIED_EMAIL` in `invitation.service.js`).

## Endpoints affected
No path or field renamed. Additive/behavioural changes only:
* `GET /organizations/:orgId` now also returns `membershipId` (caller's own).
* `PATCH /organizations/:orgId/members/:membershipId` now returns the membership **with `user`**; same-role change is a 200 no-op.
* `POST /organizations/:orgId/invitations`: 409 on duplicate live invite; 502 on email failure; email trimmed/max 254.
* `POST /invitations/accept`: 403 `EMAIL_NOT_VERIFIED`, 409 if already a member, token max 200 chars.
* `POST|PATCH /organizations`: name is trimmed.
* "Switching" is stateless: the client keeps `currentOrgId`, and `GET /organizations/:orgId` (404 unless member) is the server-side check; the org list is `GET /users/me` (not duplicated).

## Project-level access expectations (proposal for Part 4, which owns `project.policy.js`)
Current behaviour, verified in code: project/issue visibility is **org-wide**; `ProjectMember` is informational only.
| Capability | Min org role |
|---|---|
| View projects/issues/comments/analytics | VIEWER |
| Create/edit issues, comment, create labels | MEMBER |
| Delete own issue | MEMBER (any issue: ADMIN) |
| Create/update/delete project, manage project members, edit/delete labels | ADMIN |

Rules Part 3 relies on / asks Part 4 to keep: (1) **org role is the ceiling**, so project membership may narrow access but never raise it; (2) if private projects are introduced: OWNER/ADMIN see all, MEMBER/VIEWER only projects they belong to; (3) always use `req.org.id`, never a client id, and look projects up via `authorizeProject` (org-scoped); (4) `ProjectMember.membershipId` must belong to the same org (already enforced) and cascades when the org membership is removed. **These have not been confirmed with Part 4.**

## Required changes OUTSIDE this part (not implemented)
1. **Realtime leak (important)**: `infrastructure/sockets/socket.js` only checks membership at `org:join`. A removed member stays in room `org:<id>` and keeps receiving issue/comment events until they disconnect. Add and call after removal:
   ```js
   async function evictUserFromOrg(orgId, userId) {
     if (!io) return;
     for (const s of await io.in(`org:${orgId}`).fetchSockets()) if (s.user?.sub === userId) s.leave(`org:${orgId}`);
   }
   ```
   then in `membership.service.remove`, after the transaction: `await require('../../infrastructure/sockets/socket').evictUserFromOrg(orgId, target.userId)` (needs `target` returned from the lock callback).
2. `comments/comment.service.js` notifies `issue.assigneeId` / `issue.reporterId` without checking they are still org members (leaks issue titles to ex-members). Filter `targets` with the existing `repo.membersByIds(org.id, ids)`.
3. Issues keep `assigneeId` of a removed member. Suggest `issue.updateMany({ where: { organizationId, assigneeId: userId }, data: { assigneeId: null } })` on removal (Part 4).
4. Optional schema hardening: add `Invitation.invitedById String?`; at accept, require the inviter still holds ADMIN+ (today a rogue admin could invite an accomplice as ADMIN and then be removed, and the invite stays valid).
5. Stricter rate limiter on `POST /invitations/accept` (currently only the global 300/min limiter).
6. Defence in depth (low): `issue.repository.update/remove`, `project.repository.update/remove` write by bare `id` after a scoped read; `Issue.organizationId` has no FK/consistency check against `Project.organizationId`.
7. Client: `AcceptInvitePage` will now show the `EMAIL_NOT_VERIFIED` message; consider a "resend verification" link.

## Database changes
None required. (Optional: item 4 above.)

## Environment variables
None added. Existing: `DATABASE_URL`, `JWT_ACCESS_SECRET`, `CLIENT_URL` (first comma-separated entry is now used for invite links), `REDIS_URL` (optional).

## Running the tests
`cd server && npm test`. New files: `tests/unit/{organizationPolicy,authorizeOrganization,membership.service,invitation.service,organization.service,tenantIsolation}.test.js`, `tests/integration/organizations.access.test.js`, helper `tests/helpers/fakePrisma.js`.
