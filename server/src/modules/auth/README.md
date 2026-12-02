# Auth & users module

## Endpoints (all under `/api`)
| Method & path | Auth | Notes |
|---|---|---|
| POST `/auth/register` | – | 201 `{accessToken,user}` + refresh cookie |
| POST `/auth/login` | – | same shape; identical 401 for unknown email / wrong password |
| POST `/auth/refresh` | cookie, Origin-checked | rotates the refresh token (single use) |
| POST `/auth/logout` | cookie, Origin-checked | always 204, clears cookie |
| POST `/auth/verify-email` `{token}` | – | single-use, 48h |
| POST `/auth/forgot-password` `{email}` | – | always `{ok:true}`; link valid 1h |
| POST `/auth/reset-password` `{token,password}` | – | single-use; ends every session |
| POST `/auth/resend-verification` | Bearer | NEW; 3/h per user |
| POST `/auth/change-password` `{currentPassword,newPassword}` | Bearer | NEW; keeps current session, ends others |
| GET `/auth/sessions` | Bearer (+cookie to flag `current`) | NEW |
| DELETE `/auth/sessions/:id` | Bearer | NEW; own sessions only (404 otherwise) |
| POST `/auth/logout-all` | Bearer | NEW |
| GET / PATCH `/users/me` | Bearer | PATCH accepts only `name`, `avatarUrl` (https or null) |

## Session model (no schema change)
`Session.revokedAt != null` means **"consumed by rotation"**. Presenting a rotated token again later than
`AUTH_REFRESH_REUSE_GRACE_SECONDS` is treated as theft: all live sessions of that user are deleted.
Every other revocation (logout, revoke, password change/reset, logout-all) **deletes** the row, so a device that
was signed out on purpose is never mistaken for a thief.

## Optional environment variables
`BCRYPT_ROUNDS` (4-15, default 12; 4 under test), `AUTH_COOKIE_SAMESITE` (lax|strict|none, default lax),
`AUTH_COOKIE_DOMAIN`, `AUTH_REFRESH_TOKEN_IN_BODY` (default false; non-browser clients only),
`AUTH_REFRESH_REUSE_GRACE_SECONDS` (0-120, default 10). Existing: `JWT_ACCESS_SECRET` (>=32 chars, not a
placeholder, enforced in production), `JWT_ACCESS_TTL`, `REFRESH_TOKEN_TTL_DAYS`, `CLIENT_URL`.

## Maintenance
`authService.purgeExpired()` deletes expired sessions and long-expired tokens. Schedule it from `src/jobs/` (outside this module).
