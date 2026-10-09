#!/bin/bash
set -euo pipefail
options=(--no-first-run --no-default-browser-check --password-store=basic --no-sandbox)
if [[ -n "${CHROME_PROXY_SERVER:-}" ]]; then
    options+=("--proxy-server=$CHROME_PROXY_SERVER")
fi
exec /usr/bin/google-chrome-stable "${options[@]}" "$@"
