#!/usr/bin/env bash
# One-time (and safe to re-run) server setup, after the repository is cloned to
# /srv/job-tracker. Run as root:
#   sudo /srv/job-tracker/scripts/server-setup.sh
#
# Installs the accounts, the empty database, the settings files, the systemd
# units and the website's Caddy file. The tables come with the first scripts/deploy.sh,
# which also starts the workers and the website.
set -euo pipefail
repo=/srv/job-tracker
data=/var/lib/job-tracker
conf=/etc/job-tracker

# The server's shared base (carl-castillo-portfolio, server/setup.sh) comes first.
if [ ! -x /usr/local/sbin/caddy-install.sh ]; then
  echo "missing /usr/local/sbin/caddy-install.sh: run the shared base's setup first" >&2
  exit 1
fi
if [ ! -e /etc/caddy/certs/portfolio-origin-key.pem ]; then
  echo "missing /etc/caddy/certs/portfolio-origin-key.pem" >&2
  exit 1
fi

# Postgres comes with the shared base, because two projects use it.
if ! command -v pg_lsclusters >/dev/null || ! (cd / && runuser -u postgres -- psql --no-psqlrc --quiet --command='SELECT 1' >/dev/null); then
  echo "Postgres isn't installed or isn't running: run the shared base's setup first" >&2
  exit 1
fi

# Accounts without a home or a shell. Postgres lets each in as the role of the same name.
for account in pipeline jobs-backup jobs-web; do
  id "$account" >/dev/null 2>&1 || useradd --system --no-create-home --shell /usr/sbin/nologin --user-group "$account"
done
(cd / && runuser -u postgres -- psql --no-psqlrc --quiet --set=ON_ERROR_STOP=1) <"$repo/scripts/server-setup.sql"

# Folders. The dumps hold everything in the database, so only the backup account opens them.
install -d -m 755 -o root -g root "$data" "$conf"
install -d -m 700 -o jobs-backup -g jobs-backup "$data/backups"

# Settings. Each line is added only if it's missing, so edits survive a re-run. Read by
# systemd as root, so no account needs access to the files.
setting() { # file, name, value
  grep -q "^$2=" "$conf/$1" || printf '%s=%s\n' "$2" "$3" >>"$conf/$1"
}
for file in pipeline.env backup.env web.env; do
  [ -e "$conf/$file" ] || install -m 600 /dev/null "$conf/$file"
  chown root:root "$conf/$file"
  chmod 600 "$conf/$file"
done
setting pipeline.env JOBS_DATABASE_URL 'postgresql:///jobs?host=/run/postgresql'
setting pipeline.env HEALTHCHECK_SCHEDULE_URL ''
setting pipeline.env HEALTHCHECK_RUNS_URL ''
setting backup.env HEALTHCHECK_BACKUP_URL ''
setting web.env JOBS_DATABASE_URL 'postgresql:///jobs?host=/run/postgresql&user=jobs-web'
setting web.env SITE_URL 'https://jobs.carlcastillo.dev'
# Signing in stays off until both Google settings are filled in (docs/job-tracker.md, "Accounts").
setting web.env GOOGLE_CLIENT_ID ''
setting web.env GOOGLE_CLIENT_SECRET ''
setting web.env OWNER_EMAIL ''
setting web.env SIGN_IN_SECRET "$(openssl rand -hex 32)"

# The workers and the website (started by the first deploy), and the daily schedule, check
# and backup.
install -m 644 "$repo"/deploy/systemd/job-tracker-*.service "$repo"/deploy/systemd/job-tracker-*.timer \
  /etc/systemd/system/
systemctl daemon-reload
systemctl enable --quiet job-tracker-worker@extract job-tracker-worker@transform job-tracker-worker@load job-tracker-web
systemctl enable --quiet --now job-tracker-schedule.timer job-tracker-check.timer job-tracker-backup.timer

/usr/local/sbin/caddy-install.sh "$repo/deploy/job-tracker.caddy"

echo "server-setup: done"
