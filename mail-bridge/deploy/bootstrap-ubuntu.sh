#!/usr/bin/env bash
# Run only on the chosen Ubuntu deployment VM after DNS and firewall are ready.
# Usage: sudo bash ./deploy/bootstrap-ubuntu.sh connectors.company.com
set -euo pipefail
umask 077
fail() { printf '%s\n' "$*" >&2; exit 1; }
[[ ${EUID} -eq 0 ]] || fail 'Run with sudo on the deployment VM.'
[[ $# -eq 1 ]] || fail 'Usage: sudo bash deploy/bootstrap-ubuntu.sh YOUR_REAL_DOMAIN'
connector_host="${1,,}"
[[ ${#connector_host} -le 253 && "$connector_host" =~ ^[a-z0-9.-]+\.[a-z]+$ ]] || fail 'Supply a real public DNS hostname, without scheme, path or port.'
case "$connector_host" in localhost|*.localhost|*.local|*.test|*.example|example.com|*.example.com|example.net|*.example.net|example.org|*.example.org) fail 'An example or local hostname cannot be deployed.';; esac
IFS='.' read -r -a connector_labels <<< "$connector_host"
for connector_label in "${connector_labels[@]}"; do
  [[ ${#connector_label} -ge 1 && ${#connector_label} -le 63 && "$connector_label" =~ ^[a-z0-9]([a-z0-9-]*[a-z0-9])?$ ]] || fail 'Invalid DNS hostname.'
done
connector_deploy_dir="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
connector_source_dir="$(dirname -- "$connector_deploy_dir")"
for connector_required in package.json package-lock.json Dockerfile server.mjs; do
  [[ -f "$connector_source_dir/$connector_required" ]] || fail "Missing connector source file: $connector_required"
done
[[ -f "$connector_deploy_dir/compose.yaml" ]] || fail 'Missing deploy/compose.yaml.'
[[ -r /etc/os-release ]] || fail 'Cannot identify Ubuntu.'
. /etc/os-release
[[ ${ID:-} == ubuntu ]] || fail 'This installer supports Ubuntu only.'
case "${VERSION_ID:-}" in 22.04|24.04|26.04|26.10) ;; *) fail 'Use a Docker-supported Ubuntu release; Ubuntu 24.04 LTS is selected for this deployment.';; esac
connector_codename="${UBUNTU_CODENAME:-${VERSION_CODENAME:-}}"
[[ "$connector_codename" =~ ^[a-z]+$ ]] || fail 'Invalid Ubuntu codename.'

# Reuse existing Docker. Never remove conflicting packages or unrelated containers.
connector_install_engine=false
connector_install_compose=false
command -v docker >/dev/null 2>&1 || connector_install_engine=true
if ! docker compose version >/dev/null 2>&1; then connector_install_compose=true; fi
if [[ "$connector_install_engine" == true ]]; then
  for connector_conflict in docker.io docker-compose docker-compose-v2 docker-doc docker-buildx podman-docker containerd runc; do
    if dpkg-query -W -f='${Status}' "$connector_conflict" 2>/dev/null | grep -qx 'install ok installed'; then
      fail "Existing package $connector_conflict needs administrator review; no package was removed. Follow Docker's official migration instructions."
    fi
  done
fi
if ! command -v curl >/dev/null 2>&1 || ! command -v python3 >/dev/null 2>&1 || [[ "$connector_install_engine" == true || "$connector_install_compose" == true ]]; then
  apt-get update
  apt-get install -y ca-certificates curl python3
fi

# Confirm a public A record exists and points to this AWS VM's outward IPv4.
connector_public_ip="$(curl --fail --silent --show-error --max-time 15 https://checkip.amazonaws.com/)"
python3 - "$connector_host" "$connector_public_ip" <<'PY'
import ipaddress, socket, sys
host, outward = sys.argv[1:]
try:
    expected = ipaddress.ip_address(outward.strip())
    records = {ipaddress.ip_address(row[4][0]) for row in socket.getaddrinfo(host, 443, socket.AF_INET)}
except (ValueError, OSError):
    raise SystemExit('Unable to verify public DNS/IP. Set the real domain A record to this VM and retry.')
if not expected.is_global or not records or any(not ip.is_global for ip in records) or records != {expected}:
    raise SystemExit('The domain A record must point only to this VM public IPv4. Correct DNS and retry; no application keys or database were changed.')
PY

if [[ "$connector_install_engine" == true || "$connector_install_compose" == true ]]; then
  # Docker's official signed apt repository. Preserve existing repository files.
  install -d -m 0755 /etc/apt/keyrings
  if [[ ! -e /etc/apt/keyrings/docker.asc ]]; then
    connector_key_tmp="$(mktemp)"
    curl --fail --silent --show-error https://download.docker.com/linux/ubuntu/gpg -o "$connector_key_tmp"
    install -m 0644 "$connector_key_tmp" /etc/apt/keyrings/docker.asc
    rm -f -- "$connector_key_tmp"
  fi
  if [[ ! -e /etc/apt/sources.list.d/docker.sources && ! -e /etc/apt/sources.list.d/docker.list ]]; then
    connector_arch="$(dpkg --print-architecture)"
    cat > /etc/apt/sources.list.d/docker.sources <<REPO
Types: deb
URIs: https://download.docker.com/linux/ubuntu
Suites: $connector_codename
Components: stable
Architectures: $connector_arch
Signed-By: /etc/apt/keyrings/docker.asc
REPO
    chmod 0644 /etc/apt/sources.list.d/docker.sources
  fi
  # Refuse to install Docker packages from an unexpected or unsigned apt origin.
  apt-get update
  connector_packages=(docker-compose-plugin)
  if [[ "$connector_install_engine" == true ]]; then
    connector_packages=(docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin)
  fi
  connector_pinned=()
  for connector_package in "${connector_packages[@]}"; do
    connector_version="$(apt-cache madison "$connector_package" | awk '$0 ~ /https:\/\/download\.docker\.com\/linux\/ubuntu/ {print $3; exit}')"
    [[ -n "$connector_version" ]] || fail "Official Docker package unavailable: $connector_package. Existing apt configuration was preserved."
    connector_pinned+=("$connector_package=$connector_version")
  done
  apt-get install -y "${connector_pinned[@]}"
fi
docker compose version >/dev/null || fail 'Docker Compose v2+ is required.'
systemctl enable --now docker
docker info >/dev/null || fail 'Docker daemon is unavailable.'

# Reject symlinks so existing paths cannot redirect root writes.
for connector_path in /etc/jamong-connector /etc/jamong-connector/server.env /etc/jamong-connector/public.env /opt/jamong-connector /opt/jamong-connector/data /opt/jamong-connector/backups; do
  [[ ! -L "$connector_path" ]] || fail "Refusing symbolic link at $connector_path"
done
install -d -m 0700 /etc/jamong-connector
install -d -m 0755 /opt/jamong-connector
if [[ ! -d /opt/jamong-connector/data ]]; then
  install -d -o 1000 -g 1000 -m 0700 /opt/jamong-connector/data
else
  [[ $(stat -c '%u:%g' /opt/jamong-connector/data) == 1000:1000 ]] || fail 'Existing data directory ownership differs from 1000:1000; review it manually. No data was changed.'
fi
install -d -m 0700 /opt/jamong-connector/backups
python3 - "$connector_host" <<'PY'
import base64, os, pathlib, secrets, stat, sys
host = sys.argv[1]
secret_path = pathlib.Path('/etc/jamong-connector/server.env')
public_path = pathlib.Path('/etc/jamong-connector/public.env')
# Validate existing state before creating anything; never replace old keys or domain.
if secret_path.exists():
    mode = secret_path.stat()
    if not stat.S_ISREG(mode.st_mode) or mode.st_uid != 0 or stat.S_IMODE(mode.st_mode) != 0o600:
        raise SystemExit('Existing server.env must be a root-owned regular file with mode 0600; no changes made.')
    values = dict(line.split('=', 1) for line in secret_path.read_text().splitlines() if line and not line.startswith('#') and '=' in line)
    try:
        valid = len(values.get('BRIDGE_KEY', '')) >= 32 and len(base64.b64decode(values.get('CONNECTOR_VAULT_KEY', ''), validate=True)) == 32
    except ValueError:
        valid = False
    if not valid:
        raise SystemExit('Existing server.env is incomplete or invalid. Restore the original valid keys; this installer never replaces them.')
elif any(pathlib.Path('/opt/jamong-connector/data').iterdir()):
    raise SystemExit('Data exists but server.env is missing. Restore the original key file before proceeding.')
if public_path.exists():
    values = dict(line.split('=', 1) for line in public_path.read_text().splitlines() if line and not line.startswith('#') and '=' in line)
    if values.get('CONNECTOR_HOST') != host:
        raise SystemExit('Existing CONNECTOR_HOST differs. Review DNS/configuration manually; existing file was preserved.')
if not secret_path.exists():
    fd = os.open(secret_path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, 'w') as output:
        output.write('BRIDGE_KEY=' + secrets.token_urlsafe(48) + '\n')
        output.write('CONNECTOR_VAULT_KEY=' + base64.b64encode(secrets.token_bytes(32)).decode() + '\n')
if not public_path.exists():
    fd = os.open(public_path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, 'w') as output:
        output.write('CONNECTOR_HOST=' + host + '\n')
PY
# Quiet validation avoids printing resolved secret environment values.
bash "$connector_deploy_dir/manage.sh" config --quiet
bash "$connector_deploy_dir/manage.sh" build
bash "$connector_deploy_dir/manage.sh" up -d --wait --wait-timeout 120
connector_ready=false
for connector_attempt in {1..12}; do
  if curl --fail --silent --show-error --max-time 10 "https://$connector_host/healthz" 2>/dev/null | python3 -c 'import json,sys; sys.exit(0 if json.load(sys.stdin)=={"ok":True} else 1)' 2>/dev/null; then
    connector_ready=true
    break
  fi
  sleep 5
done
[[ "$connector_ready" == true ]] || fail 'Containers started, but HTTPS health check failed. Check domain DNS, Lightsail inbound 80/443 and Caddy status. Keys/data were preserved; rerun after correcting the issue.'
printf 'Connector HTTPS is ready: https://%s\n' "$connector_host"
printf '%s\n' 'No credentials were printed. Next: securely configure Site CONNECTOR_URL and CONNECTOR_KEY, then verify a real service account.'
