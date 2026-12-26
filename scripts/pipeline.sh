#!/usr/bin/env bash
# The `pipeline` command on the server's database, as the account that owns it:
#   /srv/job-tracker/scripts/pipeline.sh company list
# Runs from the repository, so file arguments are relative to /srv/job-tracker.
set -euo pipefail
cd /srv/job-tracker
exec sudo -u pipeline env PYTHONDONTWRITEBYTECODE=1 'JOBS_DATABASE_URL=postgresql:///jobs?host=/run/postgresql' \
  .venv/bin/pipeline "$@"
