# claude-setup

Sync custom Claude Code, OpenCode, Codex, and pi assets between machines, and install pi and goniec.

## Layout

```
claude/agents/    — agent definitions (*.md)
claude/skills/    — skill directories (each with SKILL.md)
claude/files/     — verbatim files copied to the ~/.claude root (e.g. statusline-command.sh)
opencode/         — OpenCode sync module (manifest, scripts, Makefile)
codex/            — Codex sync module (manifest, scripts, Makefile)
pi/               — pi install and sync module (vendor, manifest, scripts, Makefile)
goniec/           — goniec install and daemon module (vendor, unit file, scripts, Makefile)
private/          — private companion repo (submodule, opt-in; see below)
scripts/          — Python sync script, manifest, and utilities
Makefile          — top-level targets
```

## Usage

```bash
make save      # copy Claude agents, skills, files, and managed settings from ~/.claude into this repo
make install   # apply Claude agents, skills, files, and managed settings from this repo into ~/.claude
make diff      # show differences between repo and ~/.claude
make lsi       # list active Claude Code, OpenCode, and Codex instances
make get-private  # fetch the private companion repo into private/
```

## Private companion

This repo is public. Config that names internal hosts or private services
lives in `claude-setup-private`, a private repo on forgejo. It is a
submodule at `private/` with `update = none`, so a public clone works
without it. `make get-private` fetches it and checks out its `master`
branch. The pinned SHA is not maintained: commit in `private/` directly,
and do not bump the gitlink here.

`private/mcp/` syncs Claude Code's user-scope MCP servers. Run its
`make diff`, `make install` and `make save` from that directory.

## OpenCode sync

OpenCode sync is managed separately under `opencode/`.
Managed config scope is `agent`, `default_agent`, `plugins` (in `opencode.json`) and `keybinds` (in `cli.json`), plus tracked OpenCode commands and skills.

```bash
cd opencode
make save      # copy managed OpenCode commands/skills/config from ~/.config/opencode into repo
make install   # apply managed OpenCode commands/skills/config into ~/.config/opencode
make diff      # show differences between repo and ~/.config/opencode
```

## Codex sync

Codex sync is managed separately under `codex/`.
Managed config scope is `features.daemon_auto_start`, `model`, `model_reasoning_effort` (dotted keys in `config.toml`), plus tracked Codex agents, skills, and `AGENTS.md`.

```bash
cd codex
make save      # copy managed Codex agents/skills/files/config from ~/.codex into repo
make install   # apply managed Codex agents/skills/files/config into ~/.codex
make diff      # show differences between repo and ~/.codex
```

## pi

pi is installed and synced under `pi/`. `make bootstrap` installs pi from a
pinned lockfile, after it deploys the pi-censor extension. Managed config
scope is `defaultProjectTrust`, `enableInstallTelemetry`, `extensions` (in
`settings.json`), plus `AGENTS.md` and a status line extension that warns
when pi-censor is not loaded. The model config is private and lives
in the companion repo. See `pi/README.md`.

```bash
cd pi
make bootstrap # install or upgrade pi, after deploying pi-censor
make save      # copy managed pi files/settings from ~/.pi/agent into repo
make install   # apply managed pi files/settings into ~/.pi/agent
make diff      # show differences between repo and ~/.pi/agent
```

## goniec

goniec carries Zulip chat messages to the agent sessions on a host.
`goniec/` builds it from a pinned submodule and installs its daemon as a
systemd user service. See `goniec/README.md`.

```bash
cd goniec
make bootstrap       # install or upgrade goniec (needs cargo)
make install-daemon  # install the daemon's user service and goniec's Claude Code hooks
make diff            # compare the repo's unit file with the installed one
```

## Adding a new Claude agent, skill, file, or managed settings key

1. Add the entry to `scripts/manifest.json` (keep lists alphabetically sorted).
2. Run `make save` to pull the files from `~/.claude` into the repo.
3. Commit.

## Adding a new OpenCode command, skill, or managed key

1. Add the entry to `opencode/manifest.json` (keep lists alphabetically sorted).
2. Run `cd opencode && make save` to pull managed assets from `~/.config/opencode`.
3. Commit.

## Adding a new Codex agent, skill, file, or managed key

1. Add the entry to `codex/manifest.json` (keep lists alphabetically sorted).
2. Run `cd codex && make save` to pull managed assets from `~/.codex`.
3. Commit.
