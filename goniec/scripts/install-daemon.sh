#!/usr/bin/env bash
set -euo pipefail

# Installs goniec's daemon as a systemd user service, and goniec's hooks in Claude Code's
# settings. Run `make bootstrap` first.

MODULE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
UNIT_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
UNIT="$UNIT_DIR/goniec.service"

goniec="$(command -v goniec || echo "$HOME/.cargo/bin/goniec")"
if [[ ! -x "$goniec" ]]; then
    echo "goniec not found — run \`make bootstrap\` first."
    exit 1
fi

# The unit is a copy, not a link into a checkout. Remove an existing link first: copying onto a
# link would write through it into the file it points at.
mkdir -p "$UNIT_DIR"
if [[ -L "$UNIT" ]]; then
    rm "$UNIT"
fi
install -m 644 "$MODULE_DIR/files/goniec.service" "$UNIT"

# `reenable` rebuilds the link in default.target.wants, so it points at the unit above and not
# at wherever an earlier install linked it. It does not stop a running daemon.
systemctl --user daemon-reload
systemctl --user reenable goniec.service
systemctl --user start goniec.service
loginctl enable-linger

# goniec adds or updates only its own hook entries in ~/.claude/settings.json.
"$goniec" install-hooks
echo "goniec.service: $(systemctl --user is-active goniec.service)"
