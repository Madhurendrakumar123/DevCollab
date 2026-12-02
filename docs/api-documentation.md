# API
Base `/api`. Auth: `Authorization: Bearer <accessToken>`. Errors: `{ "error": { code, message, details? } }`.

Auth: POST /auth/register, /auth/login, /auth/refresh, /auth/logout, /auth/verify-email, /auth/forgot-password, /auth/reset-password
Users: GET|PATCH /users/me
Notifications: GET /notifications, POST /notifications/read-all, POST /notifications/:id/read
Invitations: POST /invitations/accept {token}
Organizations: POST /organizations; GET|PATCH|DELETE /organizations/:orgId
  /:orgId/members (GET; PATCH|DELETE /:membershipId)
  /:orgId/invitations (GET, POST; DELETE /:id)
  /:orgId/projects (GET, POST); /:projectId (GET, PATCH, DELETE); /:projectId/members; /:projectId/issues (GET, POST)
  /:orgId/issues (GET with filters); /:issueId (GET, PATCH, DELETE); /:issueId/comments (GET, POST, PATCH|DELETE /:commentId)
  /:orgId/labels, /:orgId/activity, /:orgId/analytics, /:orgId/github/status|repositories
Webhook: POST /github/webhooks
Kanban move: PATCH issue with { status, position }.

## GitHub (`/api/organizations/:orgId/github`)
| Method & path | Role | Description |
|---|---|---|
| `GET /status` | Viewer | `{ configured, implemented, oauthConfigured, installations[] }` |
| `POST /install` | Admin | `{ url }` to github.com to install the app (signed state) |
| `POST /sync` | Admin | Re-import repositories from every connected installation |
| `GET /repositories` | Viewer | Repositories with PR counts and linked project |
| `PATCH /repositories/:repoId` | Admin | `{ projectId \| null }` link a repository to a project |
| `GET /pull-requests?state=&page=&limit=` | Viewer | Paginated PRs with their linked issue |
| `DELETE /installations/:installationId` | Admin | Disconnect (removes repositories and PR history) |

Public: `GET /api/github/callback` (browser redirect from GitHub, validated by a signed `state`) and
`POST /api/github/webhooks` (HMAC-SHA256 signature).
