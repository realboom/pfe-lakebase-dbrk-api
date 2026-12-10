#!/usr/bin/env bash
# Runs the end-to-end tests against a throwaway local Postgres (needs initdb/pg_ctl on PATH).
# The cluster lives in a temp folder and is removed afterwards.
set -euo pipefail
PGBIN="${PGBIN:-$(dirname "$(command -v pg_ctl)")}"
DATA="$(mktemp -d)"
PORT="${E2E_PG_PORT:-55432}"
ROLE="00000000-0000-0000-0000-00000000e2e0"   # stands in for the Lakebase SP's application id
trap '"$PGBIN/pg_ctl" -D "$DATA" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$DATA"' EXIT

"$PGBIN/initdb" -D "$DATA" -U postgres -A trust >/dev/null
"$PGBIN/pg_ctl" -D "$DATA" -o "-p $PORT -k $DATA" -l "$DATA/log" -w start >/dev/null
psql -h localhost -p "$PORT" -U postgres -v ON_ERROR_STOP=1 -q <<SQL
CREATE DATABASE databricks_postgres;
CREATE ROLE "$ROLE" LOGIN;
GRANT CREATE ON DATABASE databricks_postgres TO "$ROLE";
SQL

DATABRICKS_HOST=https://localhost \
LAKEBASE_HOST=localhost LAKEBASE_PORT="$PORT" LAKEBASE_SSL=disable \
LAKEBASE_ENDPOINT=projects/local/branches/production/endpoints/primary \
LAKEBASE_SP_CLIENT_ID="$ROLE" LAKEBASE_AUTH_TYPE=oauth-m2m \
npx vitest run --config ./vitest.config.e2e.ts "$@"
