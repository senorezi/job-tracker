#!/usr/bin/env bash
# Updates the server to GitHub's main branch: pull, install, test, build, migrate, restart.
# On the server, as deploy: /srv/job-tracker/scripts/deploy.sh
#
# If a test or the website's build fails, the script stops before touching the database,
# and the workers and the website keep running the code they started with. Run it again
# after fixing: one that restarts in between would start on half-updated code.
set -euo pipefail
cd /srv/job-tracker
workers=(job-tracker-worker@extract job-tracker-worker@transform job-tracker-worker@load)

git fetch --quiet origin main
git merge --ff-only --quiet origin/main
echo "== code: $(git log -1 --format='%h %s')"

# Editable (-e): the pipeline finds migrations/ next to its source.
echo "== install"
[ -x .venv/bin/python ] || python3 -m venv .venv
.venv/bin/python -m pip install --quiet --disable-pip-version-check -e "./pipeline[dev]"
export NEXT_TELEMETRY_DISABLED=1
(cd web && npm ci --no-audit --no-fund --loglevel=error)

# As pipeline, the account that will run it, in a throwaway database on this Postgres.
echo "== test"
(cd pipeline && sudo -u pipeline env PYTHONDONTWRITEBYTECODE=1 \
  'PIPELINE_TEST_DATABASE_URL=postgresql:///jobs?host=/run/postgresql' \
  /srv/job-tracker/.venv/bin/python -m pytest -q -p no:cacheprovider)

# The website's tests build their own throwaway database too. That account has no home and
# can't write in this folder, so vitest keeps no cache, and its token goes in a temporary one.
vitest_data=$(sudo -u pipeline mktemp -d)
trap 'sudo -u pipeline rm -rf -- "$vitest_data"' EXIT
(cd web && sudo -u pipeline env "XDG_DATA_HOME=$vitest_data" \
  'PIPELINE_TEST_DATABASE_URL=postgresql:///jobs?host=/run/postgresql&user=pipeline' \
  node node_modules/vitest/vitest.mjs run --reporter=dot --configLoader=runner --cache=false --fsModuleCache=false)

echo "== build"
(cd web && npm run build)

# The workers stop first (each finishes the run it holds), so old code never meets new
# tables. If a migration fails they stay stopped: fix it and run this again.
echo "== migrate"
sudo systemctl stop "${workers[@]}"
scripts/pipeline.sh migrate --database jobs
sudo -u pipeline psql --no-psqlrc --quiet --set=ON_ERROR_STOP=1 --host=/run/postgresql --file=scripts/web-grants.sql jobs

echo "== start"
sudo systemctl start "${workers[@]}"
sleep 5
if ! systemctl is-active --quiet "${workers[0]}" || ! systemctl is-active --quiet "${workers[1]}" ||
  ! systemctl is-active --quiet "${workers[2]}"; then
  echo "== a worker isn't running: journalctl -u 'job-tracker-worker@*' -n 50" >&2
  exit 1
fi

# Every address the pages read, so a missing right to a table stops here, not at a visitor.
sudo systemctl restart job-tracker-web
answers() {
  local path
  for path in changes jobs companies runs me; do
    curl -fsS -o /dev/null "http://127.0.0.1:3002/api/$path" || return 1
  done
}
for _ in $(seq 1 30); do
  if answers 2>/dev/null; then
    echo "== deployed: the three workers are running and the website answers"
    exit 0
  fi
  sleep 1
done
echo "== the website didn't answer within 30 seconds: journalctl -u job-tracker-web -n 50" >&2
exit 1
