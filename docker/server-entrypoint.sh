#!/bin/sh
# Applies the database schema, then starts the API.
set -eu

if ls prisma/migrations/*/migration.sql >/dev/null 2>&1; then
  echo "[entrypoint] applying committed migrations"
  npx --no-install prisma migrate deploy
elif [ "${ALLOW_DB_PUSH:-false}" = "true" ]; then
  # No migration is committed yet (see docs/deployment.md). `db push` is fine for local/demo use only:
  # it can drop data when the schema changes and leaves no history.
  echo "[entrypoint] WARNING: no committed migrations - syncing the schema with 'prisma db push' (ALLOW_DB_PUSH=true)" >&2
  npx --no-install prisma db push --skip-generate
else
  echo "[entrypoint] ERROR: server/prisma/migrations has no migration, so 'prisma migrate deploy' would create no tables." >&2
  echo "[entrypoint] Create one:  cd server && npx prisma migrate dev --name init   (then commit it)" >&2
  echo "[entrypoint] For a throwaway local stack only, set ALLOW_DB_PUSH=true." >&2
  exit 1
fi

exec node src/server.js
