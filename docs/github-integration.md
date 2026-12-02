# GitHub integration

DevCollab links work items to real development activity:

| GitHub event | What happens to the linked issue |
|---|---|
| Branch pushed, name contains the issue key (`feat/dev-12-add-login`) | `Todo` -> `In Progress`, branch name saved |
| Pull request opened / reopened / ready for review | `Todo` or `In Progress` -> `In Review` (a **draft** PR only reaches `In Progress`) |
| Pull request merged | `Done` (completion time set; assignee and reporter notified) |
| Pull request closed without merging | `In Review` -> `In Progress` (only if no other PR is still open) |
| New commits pushed to the PR | nothing (never overrides a manual move) |

Every automatic change is recorded in the activity timeline as "GitHub", and open boards update live over Socket.IO.

## How a PR is matched to an issue
In this order: the **branch name**, the **PR title**, then closing keywords in the **PR body** (`closes DEV-12`, `fixes DEV-3`).
A key only counts if a project with that key exists in the organization, so `utf-8` never links to anything.
Once linked, a PR stays linked to the same issue.

## Architecture
- `GithubInstallation`: one GitHub App installation belongs to **exactly one organization** (`installationId` is unique).
  This is the tenant boundary: every webhook is routed to an organization by its installation id and then only touches that organization's data.
- Install flow: `POST /organizations/:orgId/github/install` returns a github.com URL containing a signed, 10-minute `state` (org + user).
  GitHub redirects the browser to `GET /api/github/callback`, which verifies the state, re-checks the user is still an admin,
  verifies (via the app's OAuth credentials) that the person really owns that installation, stores it and imports the repositories.
- Webhooks: `POST /api/github/webhooks` verifies `X-Hub-Signature-256` over the raw body, persists the delivery
  (`WebhookDelivery`, unique per `X-GitHub-Delivery`, so redeliveries are de-duplicated) and then enqueues a BullMQ job.
  `jobs/githubWebhook.worker.js` processes it with retries and a recovery sweeper; without Redis the event is processed inline.
  Pull request and `push` events are handled in one transaction together with outbox rows for realtime/cache/notification
  side effects. Details: [part8-webhooks-realtime.md](part8-webhooks-realtime.md). Installation flow: [part7-github-installation.md](part7-github-installation.md).
- Out-of-order delivery is handled: a late `opened` can't resurrect a PR already seen as merged/closed.
- Disconnecting removes the installation, its repositories and their PR history (issues keep their branch names).

## Option A: try it locally in 2 minutes (no GitHub App)
```bash
# server/.env  (any value works)
GITHUB_WEBHOOK_SECRET=dev-secret
# restart the API, then:
cd server
npm run github:demo -- all        # setup, branch push, PR opened, PR merged (3s apart) on issue DEV-4
npm run github:demo -- reset      # put DEV-4 back to Todo and remove the demo PR
```
Keep the Platform board open while it runs and watch DEV-4 move. The GitHub page lists the demo repo and PR.
The script signs its webhooks exactly like GitHub does.

## Option B: a real GitHub App
1. GitHub -> Settings -> Developer settings -> **GitHub Apps -> New GitHub App**.
2. **Homepage URL**: `http://localhost:5173`.
3. **Callback URL**: `http://localhost:4000/api/github/callback` and tick **Request user authorization (OAuth) during installation**.
4. **Webhook**: Active. URL = a public tunnel to your API (GitHub can't reach localhost):
   `npx smee-client --url https://smee.io/<your-channel> --target http://localhost:4000/api/github/webhooks`
   Secret = the same value as `GITHUB_WEBHOOK_SECRET`.
5. **Permissions** (Repository): Pull requests = Read-only, Contents = Read-only, Metadata = Read-only.
   **Subscribe to events**: Pull request, Push.
6. Create the app, then note: **App ID**, the **slug** (`github.com/apps/<slug>`), **Client ID**, generate a **client secret** and a **private key** (.pem).
7. `server/.env`:
   ```
   GITHUB_APP_ID=123456
   GITHUB_APP_SLUG=your-app-slug
   GITHUB_WEBHOOK_SECRET=the-secret-from-step-4
   GITHUB_CLIENT_ID=Iv1.xxxxxxxx
   GITHUB_CLIENT_SECRET=xxxxxxxx
   GITHUB_APP_PRIVATE_KEY=<output of: base64 -w0 your-key.pem>
   ```
   (The key may also be a PEM with `\n` escapes.) Restart the API.
8. In DevCollab: **GitHub -> Connect GitHub**, install on your account, pick repositories, and you're redirected back with the repos imported.
9. Create a branch named after an issue: `git checkout -b feat/dev-4-github-webhook-handler`, push it, open a PR, merge it.

In production `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` are required; without them the callback refuses to attach an installation.

## Not implemented yet
- Manually linking/unlinking a PR to an issue from the UI.
- A commit list in the UI (commits from `push` events are stored and shown as `COMMITS_PUSHED` activity), review/CI status, and posting comments back to GitHub.
- A single PR that references several issues links to the first match only.
