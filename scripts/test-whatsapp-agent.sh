#!/bin/sh
# WhatsApp agent tests: Deno unit tests, then the database integration tests
# against a DISPOSABLE Supabase Postgres container (removed at the end).
# Needs deno and a running Docker. Never uses a Roogo database.
set -eu
cd "$(dirname "$0")/../supabase/functions"
IMAGE="${WHATSAPP_TEST_PG_IMAGE:-public.ecr.aws/supabase/postgres:17.4.1.048}"
NAME="wa-agent-testdb-$$"
PORT="${WHATSAPP_TEST_PG_PORT:-54329}"

deno test --allow-env --allow-read tests/whatsapp/webhook.test.ts tests/whatsapp/media.test.ts

docker run -d --rm --name "$NAME" -e POSTGRES_PASSWORD=testpass -p "$PORT:5432" "$IMAGE" >/dev/null
trap 'docker rm -f "$NAME" >/dev/null 2>&1 || true' EXIT
i=0
until docker exec "$NAME" pg_isready -U postgres -h localhost >/dev/null 2>&1; do
  i=$((i + 1)); [ "$i" -gt 60 ] && { echo "Postgres did not start"; exit 1; }; sleep 2
done
sleep 5 # the image finishes its init scripts after accepting connections

WHATSAPP_TEST_DATABASE_URL="postgres://postgres:testpass@127.0.0.1:$PORT/postgres" \
  deno test --allow-env --allow-read --allow-net="127.0.0.1:$PORT" --allow-sys tests/whatsapp/db.integration.test.ts

# The cron files must at least parse and run on the same image.
docker exec -i -e PGPASSWORD=testpass "$NAME" psql -v ON_ERROR_STOP=1 -q -U supabase_admin -h localhost -d postgres <<'SQL'
select vault.create_secret('http://127.0.0.1:9/never-called', 'whatsapp_worker_url');
select vault.create_secret('test-secret', 'whatsapp_worker_secret');
SQL
docker exec -i -e PGPASSWORD=testpass "$NAME" psql -v ON_ERROR_STOP=1 -q -U postgres -h localhost -d postgres < ../whatsapp/cron_enable.sql
docker exec -i -e PGPASSWORD=testpass "$NAME" psql -v ON_ERROR_STOP=1 -q -U postgres -h localhost -d postgres < ../whatsapp/cron_enable.sql
docker exec -i -e PGPASSWORD=testpass "$NAME" psql -v ON_ERROR_STOP=1 -tA -U postgres -h localhost -d postgres -c "select count(*) from cron.job where jobname = 'whatsapp-media-worker'" | grep -qx 1
docker exec -i -e PGPASSWORD=testpass "$NAME" psql -v ON_ERROR_STOP=1 -q -U postgres -h localhost -d postgres < ../whatsapp/cron_disable.sql
docker exec -i -e PGPASSWORD=testpass "$NAME" psql -v ON_ERROR_STOP=1 -tA -U postgres -h localhost -d postgres -c "select count(*) from cron.job where jobname = 'whatsapp-media-worker'" | grep -qx 0
echo "WhatsApp agent: all tests passed"
