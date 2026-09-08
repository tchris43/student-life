#!/bin/bash
# summit/v1/tests/tools/loadtest/apply-migrations.sh
#
# IN ONE LINE: apply every migration in summit/v1/migrations/ to the LOCAL
# Supabase Postgres, in order, reporting which ones fail rather than stopping.
#
# WHY NOT `supabase db reset`
# The CLI applies migrations from supabase/migrations/ with its own timestamp
# naming. Summit's live migrations are in summit/v1/migrations/ with 001_ .. 097_
# names and are the source of truth for production. Copying or renaming them to
# satisfy the CLI would create a second, drifting copy of the schema -- so this
# feeds the real files straight to psql instead.
#
# WHY IT DOES NOT STOP ON THE FIRST FAILURE
# A handful of migrations use pg_net and vault, which exist only on hosted
# Supabase. Those are the Discord-webhook alerting path, which is already dead in
# production (alerts moved to Resend email), so they are inert for load testing.
# Stopping on them would block the other ~95. Every failure is printed with its
# first ERROR line so a NEW failure is visible rather than lost in the noise.
#
# Run from Windows as:
#   MSYS_NO_PATHCONV=1 wsl -d Ubuntu-24.04 -u root -- bash <this file, /mnt/c path>

set -u

MIGRATIONS_DIR="${1:-/mnt/c/Users/taych/projects/student-life-loadtest/summit/v1/migrations}"
CONTAINER="${LOADTEST_DB_CONTAINER:-supabase_db_v1}"

cd "$MIGRATIONS_DIR" || { echo "no migrations dir at $MIGRATIONS_DIR"; exit 1; }

ok=0
fail=0
failed_files=""

for f in $(ls -- *.sql | sort); do
  if docker exec -i "$CONTAINER" psql -U postgres -d postgres -q -v ON_ERROR_STOP=1 \
       < "$f" > /tmp/mig_out.txt 2>&1; then
    ok=$((ok + 1))
  else
    fail=$((fail + 1))
    failed_files="$failed_files $f"
    echo "FAIL $f :: $(grep -m1 'ERROR' /tmp/mig_out.txt | cut -c1-150)"
  fi
done

echo "--- applied=$ok failed=$fail ---"
[ -n "$failed_files" ] && echo "failed:$failed_files"
echo -n 'public tables now: '
docker exec -i "$CONTAINER" psql -U postgres -d postgres -t -A \
  -c "select count(*) from information_schema.tables where table_schema='public'"
