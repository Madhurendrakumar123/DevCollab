# Database design
See `server/prisma/schema.prisma`. Key points: Membership(user, org, role) is the tenant boundary; Issue numbering is per
project via `Project.issueCounter` (atomic increment); `Issue.position` orders cards within a Kanban column; Session and
AuthToken store only token hashes; OutboxEvent supports reliable event publishing.

## Setup, migrations and seed
See [`server/prisma/README.md`](../server/prisma/README.md) for setup commands, seed accounts, tenant model and proposed schema changes.
