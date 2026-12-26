#!/usr/bin/env bash
# Nightly backup of the jobs database, newest 7 kept. Runs as jobs-backup from
# job-tracker-backup.service (timer: 3:50 AM Eastern).
# By hand: sudo systemctl start job-tracker-backup
# To restore, see docs/job-tracker.md, "Server".
set -euo pipefail

host=${PGHOST:-/run/postgresql}
database=${JOBS_DATABASE:-jobs}
dir=${BACKUP_DIR:-/var/lib/job-tracker/backups}
keep=7
stamp=$(date -u +%Y-%m-%dT%H%M%SZ)

# Under another name first, so an unfinished file never counts as a backup. pg_restore
# then reads all of it back, without a database, to prove it's complete.
pg_dump --host="$host" --format=custom --file="$dir/unfinished.dump" "$database"
pg_restore --file=/dev/null "$dir/unfinished.dump"
mv "$dir/unfinished.dump" "$dir/jobs-$stamp.dump"

# Keep the newest $keep. :? stops the script if a name is ever empty.
find "$dir" -maxdepth 1 -name 'jobs-*.dump' -printf '%f\n' | sort -r | tail -n +$((keep + 1)) |
  while read -r old; do rm -f "${dir:?}/${old:?}"; done

size=$(du -h "$dir/jobs-$stamp.dump" | cut -f1)
echo "backup: jobs-$stamp.dump ($size); $(find "$dir" -maxdepth 1 -name 'jobs-*.dump' | wc -l) kept"
