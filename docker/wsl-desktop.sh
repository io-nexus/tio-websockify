#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
action="${1:-up}"
if [[ "$EUID" -ne 0 ]]; then
    echo "Run this script as root (sudo or wsl -u root)." >&2
    exit 1
fi
case "$action" in
    up|build) ;;
    down) exec docker compose down ;;
    status) exec docker compose ps ;;
    *) echo "Usage: $0 [up|build|down|status]" >&2; exit 1 ;;
esac
# Empty proxy values explicitly select direct connections.
export BUILD_PROXY="${BUILD_PROXY-}"
export CHROME_PROXY_SERVER="${CHROME_PROXY_SERVER-}"
if [[ "$BUILD_PROXY" =~ [[:space:]\"\\%] ]]; then
    echo "BUILD_PROXY must not contain whitespace, quotes, backslashes or percent signs." >&2
    exit 1
fi
if [[ -n "$BUILD_PROXY" && "$BUILD_PROXY" != http://* && "$BUILD_PROXY" != https://* ]]; then
    echo "BUILD_PROXY must be an HTTP or HTTPS proxy URL." >&2
    exit 1
fi
export http_proxy="$BUILD_PROXY" https_proxy="$BUILD_PROXY"
export HTTP_PROXY="$BUILD_PROXY" HTTPS_PROXY="$BUILD_PROXY"
unset ALL_PROXY all_proxy
export no_proxy=localhost,127.0.0.1 NO_PROXY=localhost,127.0.0.1
if [[ ! -f target/tio-websockify-1.0.0.jar ]]; then
    echo "Run build in the project directory before building the image." >&2
    exit 1
fi
if ! command -v docker >/dev/null 2>&1 || ! docker compose version >/dev/null 2>&1; then
    apt-get update
    if ! command -v docker >/dev/null 2>&1; then
        DEBIAN_FRONTEND=noninteractive apt-get install -y docker.io
    fi
    if ! docker compose version >/dev/null 2>&1; then
        if apt-cache show docker-compose-v2 >/dev/null 2>&1; then
            DEBIAN_FRONTEND=noninteractive apt-get install -y docker-compose-v2
        elif apt-cache show docker-compose-plugin >/dev/null 2>&1; then
            DEBIAN_FRONTEND=noninteractive apt-get install -y docker-compose-plugin
        else
            DEBIAN_FRONTEND=noninteractive apt-get install -y docker-compose
        fi
        docker compose version
    fi
fi
mkdir -p /etc/systemd/system/docker.service.d
proxy_config="$(printf '[Service]\nEnvironment="HTTP_PROXY=%s"\nEnvironment="HTTPS_PROXY=%s"\nEnvironment="NO_PROXY=localhost,127.0.0.1"\n' "$BUILD_PROXY" "$BUILD_PROXY")"
proxy_file=/etc/systemd/system/docker.service.d/http-proxy.conf
if [[ ! -f "$proxy_file" ]] || [[ "$(cat "$proxy_file")" != "$proxy_config" ]]; then
    printf '%s\n' "$proxy_config" > "$proxy_file"
    systemctl daemon-reload
    systemctl restart docker
fi
systemctl start docker
docker build --pull --build-arg HTTP_PROXY="$BUILD_PROXY" \
    --build-arg HTTPS_PROXY="$BUILD_PROXY" \
    --build-arg NO_PROXY="$NO_PROXY" \
    -t tio-websockify-desktop:latest .
if [[ "$action" == build ]]; then
    exit 0
fi
mkdir -p .local
if [[ ! -f .local/vnc-password ]]; then
    umask 077
    head -c 6 /dev/urandom | base64 > .local/vnc-password
fi
chown 1000:1000 .local/vnc-password
chmod 600 .local/vnc-password
docker compose up -d --wait --wait-timeout 120
echo "Desktop: http://localhost:${DESKTOP_PORT:-8080}/vnc.html"
echo 'Read the VNC password from .local/vnc-password.'
