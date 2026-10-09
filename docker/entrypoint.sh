#!/bin/bash
set -euo pipefail
umask 077
mkdir -p "$HOME/.vnc" "$HOME/Desktop" "$XDG_RUNTIME_DIR"
password_file="${VNC_PASSWORD_FILE:-/run/secrets/vnc_password}"
if [[ ! -r "$password_file" ]]; then
    echo "VNC_PASSWORD_FILE must point to a readable password file." >&2
    exit 1
fi
password="$(cat "$password_file")"
if [[ "$password" == *$'\n'* ]] || ! LC_ALL=C grep -Eq '^[ -~]{6,8}$' <<< "$password"; then
    echo "Use a VNC password containing 6 to 8 printable ASCII characters." >&2
    exit 1
fi
printf '%s\n' "$password" | tigervncpasswd -f > "$HOME/.vnc/passwd"
unset password
cp /opt/desktop/google-chrome.desktop "$HOME/Desktop/google-chrome.desktop"
chmod 700 "$HOME/Desktop/google-chrome.desktop"
exec /usr/bin/supervisord -c /etc/supervisor/supervisord.conf
