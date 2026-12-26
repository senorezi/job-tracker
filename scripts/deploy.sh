#!/usr/bin/env bash
# Updates the server to GitHub's main branch: pull, install, test, migrate, restart.
# On the server, as deploy: /srv/job-tracker/scripts/deploy.sh
#
# If a test fails, the script stops before touching the database, and the workers keep
# running the code they started with. Run it again after fixing: a worker that restarts
# in between would start on the new code.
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

# As pipeline, the account that will run it, in a throwaway database on this Postgres.
echo "== test"
(cd pipeline && sudo -u pipeline env PYTHONDONTWRITEBYTECODE=1 \
  'PIPELINE_TEST_DATABASE_URL=postgresql:///jobs?host=/run/postgresql' \
  /srv/job-tracker/.venv/bin/python -m pytest -q -p no:cacheprovider)

# The workers stop first (each finishes the run it holds), so old code never meets new
# tables. If a migration fails they stay stopped: fix it and run this again.
echo "== migrate"
sudo systemctl stop "${workers[@]}"
scripts/pipeline.sh migrate --database jobs

echo "== start"
sudo systemctl start "${workers[@]}"
sleep 5
if ! systemctl is-active --quiet "${workers[0]}" || ! systemctl is-active --quiet "${workers[1]}" ||
  ! systemctl is-active --quiet "${workers[2]}"; then
  echo "== a worker isn't running: journalctl -u 'job-tracker-worker@*' -n 50" >&2
  exit 1
fi
echo "== deployed: the three workers are running"
