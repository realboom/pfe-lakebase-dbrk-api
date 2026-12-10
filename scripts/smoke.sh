#!/usr/bin/env bash
# Post-deploy smoke test against the deployed app, with your Databricks login.
#   scripts/smoke.sh <profile> [app-name]
# Databricks Apps require a Databricks OAuth token on every request (no API key).
set -euo pipefail
PROFILE="${1:?usage: scripts/smoke.sh <profile> [app-name]}"
APP="${2:-pfe-lakebase-dbrk-api-dev}"
URL="$(databricks apps get "$APP" --profile "$PROFILE" -o json | python3 -c 'import json,sys;print(json.load(sys.stdin)["url"])')"
TOKEN="$(databricks auth token --profile "$PROFILE" -o json | python3 -c 'import json,sys;print(json.load(sys.stdin)["access_token"])')"
call() { curl -sS -f -H "Authorization: Bearer $TOKEN" -H "X-Correlation-Id: smoke-$$" "$URL$1"; echo; }
echo "App: $URL"
call /version
call /test-lakebase
call "/logs?correlationId=smoke-$$"
