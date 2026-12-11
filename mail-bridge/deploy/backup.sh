#!/usr/bin/env bash
# Run on the deployed VM as root. Creates a consistent short-downtime DB backup.
set -euo pipefail
umask 077
connector_deploy_dir="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
connector_backup_dir="${1:-/opt/jamong-connector/backups}"
mkdir -p -- "$connector_backup_dir"
chmod 700 -- "$connector_backup_dir"
connector_backup_path="$connector_backup_dir/connector-$(date -u +%Y%m%dT%H%M%SZ).tar.gz"
if [[ -e "$connector_backup_path" ]]; then
  printf '%s\n' 'Backup already exists; nothing changed.' >&2
  exit 1
fi
"$connector_deploy_dir/manage.sh" stop -t 30 connector
trap '"$connector_deploy_dir/manage.sh" start connector >/dev/null' EXIT
# Do not copy a live SQLite database while its WAL is changing.
tar -C /opt/jamong-connector/data -czf "$connector_backup_path" .
printf 'Created %s\n' "$connector_backup_path"
