#!/usr/bin/env bash
set -euo pipefail
connector_deploy_dir="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
exec docker compose --env-file /etc/jamong-connector/public.env -f "$connector_deploy_dir/compose.yaml" "$@"
