#!/bin/bash
# summit/v1/tests/tools/loadtest/start-server.sh
#
# IN ONE LINE: start Summit pointed at the LOCAL WSL Supabase stack, in mock
# mode, on port 3100 -- the target the load harness expects.
#
# WHY A SCRIPT AND NOT A DOCUMENTED COMMAND LINE
# server.js loads .env, and .env in this repo points at PRODUCTION Supabase.
# Forgetting one override means a load test writing hundreds of synthetic
# sessions into the real database. Passed env vars beat .env (dotenv does not
# overwrite what is already set), so every override lives here rather than in a
# README line somebody retypes from memory.
#
# THE FLAGS, AND WHY EACH ONE
#   TEST_MOCK_ANTHROPIC=1  no Anthropic call is made -- this is what makes the
#                          whole exercise cost $0.
#   SUMMIT_TEST_AUTH=1     enables the X-Test-User-Id header seam already in
#                          server.js:266, so 150 virtual students skip GoTrue's
#                          rate limiter (which would otherwise be the thing
#                          measured instead of the probe path).
#   PORT=3100              off 3000 so a dev server or the deploy gate can run
#                          at the same time without a port fight.
#
# KNOWN LIMITATION, state it whenever quoting a result: TEST_MOCK_ANTHROPIC=1
# also routes token_usage writes to CSV instead of the database (the #227 guard
# in token-usage.js). So this tier does NOT exercise the per-insert
# trg_token_usage_is_internal trigger, which is one of the plausible bottlenecks.
# Measuring that needs a real-model run.
#
# Usage:  bash tests/tools/loadtest/start-server.sh

set -euo pipefail

cd "$(dirname "$0")/../../.." || exit 1

WSL_DISTRO="${LOADTEST_WSL_DISTRO:-Ubuntu-24.04}"
WSL_IP="$(wsl -d "$WSL_DISTRO" -u root -- hostname -I | awk '{print $1}' | tr -d '\r')"

if [ -z "$WSL_IP" ]; then
  echo "Could not resolve the WSL VM address -- is the distro running?" >&2
  exit 1
fi

# AUDIT: the CLI's standard local demo key, identical on every machine and
# published in Supabase's own docs. It is not a secret, and it only ever unlocks
# a throwaway container. The production service key must never appear here.
LOCAL_SERVICE_KEY='eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImV4cCI6MTk4MzgxMjk5Nn0.EGIM96RAZx35lJzdJsyH-qQwv8Hdp7fsn3W0YpN81IU'

echo "Summit -> local stack at http://$WSL_IP:54321, mock mode, port 3100"

exec env \
  SUPABASE_URL="http://$WSL_IP:54321" \
  SUPABASE_SERVICE_KEY="$LOCAL_SERVICE_KEY" \
  TEST_MOCK_ANTHROPIC=1 \
  SUMMIT_TEST_AUTH=1 \
  PORT=3100 \
  node server.js
