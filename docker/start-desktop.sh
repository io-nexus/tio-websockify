#!/bin/bash
set -euo pipefail
for attempt in {1..60}; do
    if xdpyinfo -display "$DISPLAY" >/dev/null 2>&1; then
        exec dbus-run-session -- startxfce4
    fi
    sleep 1
done
echo "VNC display did not become ready." >&2
exit 1
