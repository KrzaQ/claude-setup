#!/usr/bin/env bash
set -euo pipefail

# Installs `pi` (the pi coding agent) with its pi-censor extension. goniec also runs pi for its
# local-model bots.
# vendor/pi pins the whole dependency tree with a lockfile, and `npm ci` installs exactly that
# tree into its own directory. --ignore-scripts keeps package install scripts from running.

MODULE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
REPO_DIR="$(cd "$MODULE_DIR/.." && pwd)"
SRC="$MODULE_DIR/vendor/pi"
DEST="${XDG_DATA_HOME:-$HOME/.local/share}/pi-coding-agent"
BIN="$HOME/.local/bin/pi"
NODE_MIN=22.19.0

if ! command -v npm &>/dev/null; then
    echo "npm not found — install Node.js $NODE_MIN or newer first."
    exit 1
fi

node_version="$(node --version)"
node_version="${node_version#v}"
if [[ "$(printf '%s\n%s\n' "$NODE_MIN" "$node_version" | sort -V | head -n1)" != "$NODE_MIN" ]]; then
    echo "pi needs Node.js $NODE_MIN or newer; this machine has $node_version."
    exit 1
fi

# When fd or rg is missing, pi downloads it from the tool's latest GitHub release, with no pinned
# version and no checksum, into ~/.pi/agent/bin, which it searches before $PATH. Install them
# from the system's package manager instead.
missing=()
command -v fd &>/dev/null || command -v fdfind &>/dev/null || missing+=(fd)
command -v rg &>/dev/null || missing+=(ripgrep)
if (( ${#missing[@]} )); then
    echo "pi needs these from the system's package manager first: ${missing[*]}"
    exit 1
fi

# pi asks before no tool call; pi-censor makes interactive sessions ask. It is deployed first,
# so a failure here stops before pi is installed. PI_CENSOR_REPO wins, so a machine where
# pi-censor is being developed deploys that working tree instead of the pinned submodule.
CENSOR="${PI_CENSOR_REPO:-$MODULE_DIR/vendor/pi-censor}"
if [[ -z "${PI_CENSOR_REPO:-}" ]]; then
    (cd "$REPO_DIR" && git submodule update --init pi/vendor/pi-censor)
fi
if [[ ! -f "$CENSOR/Makefile" ]]; then
    echo "No pi-censor checkout at $CENSOR; pi is not installed without it."
    echo "Run \`git submodule update --init pi/vendor/pi-censor\`, or set PI_CENSOR_REPO=/path/to/pi-censor."
    exit 1
fi
(cd "$CENSOR" && make deploy)

# pi-web adds web_search and web_fetch, which pi lacks. PI_WEB_REPO deploys a working tree
# instead of the pinned submodule, as PI_CENSOR_REPO does for pi-censor.
WEB="${PI_WEB_REPO:-$MODULE_DIR/vendor/pi-web}"
if [[ -z "${PI_WEB_REPO:-}" ]]; then
    (cd "$REPO_DIR" && git submodule update --init pi/vendor/pi-web)
fi
if [[ ! -f "$WEB/Makefile" ]]; then
    echo "No pi-web checkout at $WEB."
    echo "Run \`git submodule update --init pi/vendor/pi-web\`, or set PI_WEB_REPO=/path/to/pi-web."
    exit 1
fi
(cd "$WEB" && make deploy)

# The stamp is a copy of the lockfile, written only after a successful install.
stamp="$DEST/.installed-lock"
if cmp -s "$SRC/package-lock.json" "$stamp" && [[ -x "$DEST/node_modules/.bin/pi" ]]; then
    echo "pi is already installed and current ($DEST)."
else
    mkdir -p "$DEST"
    rm -f "$stamp"
    cp "$SRC/package.json" "$SRC/package-lock.json" "$DEST/"
    (cd "$DEST" && npm ci --ignore-scripts --no-audit --no-fund)
    cp "$SRC/package-lock.json" "$stamp"
    echo "pi installed in $DEST."
fi

target="$DEST/node_modules/.bin/pi"
if [[ -e "$BIN" || -L "$BIN" ]] && [[ "$(readlink "$BIN")" != "$target" ]]; then
    echo "$BIN exists and is not this install's link; leaving it alone."
    exit 1
fi
mkdir -p "$(dirname "$BIN")"
ln -sfn "$target" "$BIN"
echo "pi: $BIN"

# pi gets its models only from models.json; there is no login. That file names internal hosts,
# so the private companion generates it, and pi is unusable until it has run.
AGENT_DIR="${PI_CODING_AGENT_DIR:-$HOME/.pi/agent}"
if [[ ! -f "$AGENT_DIR/models.json" ]]; then
    echo
    echo "pi has no models yet: $AGENT_DIR/models.json is missing. Generate it with:"
    if [[ ! -f "$REPO_DIR/private/ollama/Makefile" ]]; then
        echo "  make -C \"$REPO_DIR\" get-private"
    fi
    echo "  make -C \"$REPO_DIR/private/ollama\" pi-install"
fi
