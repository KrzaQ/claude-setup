# claude-setup

Sync custom Claude Code, OpenCode, and Codex assets between machines.

## Layout

```
claude/agents/    — agent definitions (*.md)
claude/skills/    — skill directories (each with SKILL.md)
claude/files/     — verbatim files copied to the ~/.claude root (e.g. statusline-command.sh)
opencode/         — OpenCode sync module (manifest, scripts, Makefile)
codex/            — Codex sync module (manifest, scripts, Makefile)
scripts/          — Python sync script, manifest, and utilities
Makefile          — top-level targets
```

## Usage

```bash
make save      # copy Claude agents, skills, files, and managed settings from ~/.claude into this repo
make install   # apply Claude agents, skills, files, and managed settings from this repo into ~/.claude
make diff      # show differences between repo and ~/.claude
make lsi       # list active Claude Code, OpenCode, and Codex instances
```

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
