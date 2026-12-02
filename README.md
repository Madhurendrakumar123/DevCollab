# DevCollab

Developer-focused collaboration and project management platform with GitHub integration.

- `server/`: Express + Prisma + BullMQ + Socket.IO API (multi-tenant, role-based).
- `client/`: React + TypeScript + Tailwind SPA (Kanban board, issue details, analytics, members, settings).

Quick start: `docker compose up --build`, then open http://localhost:5173. See `docs/setup-guide.md`.

## Documentation
- [`docs/setup-guide.md`](docs/setup-guide.md): run with Docker or locally, run the tests, CI overview.
- [`docs/deployment.md`](docs/deployment.md): topology, production requirements, **every environment variable**, migrations, client lockfile, known limitations.
- [`docs/github-integration.md`](docs/github-integration.md): GitHub App setup and event handling.
- [`docs/api-documentation.md`](docs/api-documentation.md), [`docs/architecture.md`](docs/architecture.md).

## Before first deployment (one-time)
1. Run the committed migrations (`cd server && npx prisma migrate deploy`; the Docker image does this on start-up).
2. Keep `client/package-lock.json` committed (regenerate with `npm run client:lock` after changing client dependencies).

## Known gaps
- GitHub: install flow, repository sync and webhook processing are implemented. Commits from `push` events are stored and linked to issues (shown in the issue activity feed); manual PR linking, a commit list in the UI and CI/review status are not implemented.
- Notifications are stored server-side and not pushed over the socket; the client polls every 30 s.
- Email is printed to the API console; no SMTP provider is wired in, so invitation links must be taken from the logs until one is.
- Full list: [`docs/deployment.md#known-limitations`](docs/deployment.md#known-limitations).
