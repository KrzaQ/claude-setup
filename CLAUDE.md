# Project conventions

This repo syncs Claude Code, OpenCode, Codex and pi assets between machines, and installs pi and goniec.

## Structure

- `claude/agents/<name>.md` — agent definitions
- `claude/skills/<name>/SKILL.md` — skill definitions
- `claude/files/<name>` — verbatim files copied to/from the `~/.claude` root (e.g. `statusline-command.sh`)
- `scripts/manifest.json` — canonical list of tracked agents, skills, and managed settings keys
- `scripts/sync.py` — Claude Code save/install/diff logic (Python, run via `uv`)
- `claude/config/managed-settings.json` — repo-managed subset of Claude Code settings (`settings.json`)
- `scripts/ai-instances.sh` — list active Claude Code / OpenCode / Codex processes (`make lsi`)
- `opencode/commands/<name>.md` — OpenCode custom command templates
- `opencode/skills/<name>/...` — OpenCode skill definitions
- `opencode/config/managed.json` — repo-managed subset of OpenCode config (`opencode.json`)
- `opencode/config/managed-cli.json` — repo-managed subset of OpenCode CLI config (`cli.json`)
- `opencode/manifest.json` — OpenCode commands, skills, and managed config keys
- `opencode/scripts/sync.py` — OpenCode save/install/diff logic (Python, run via `uv`)
- `opencode/Makefile` — OpenCode `save` / `install` / `diff` targets
- `codex/agents/<name>.toml` — Codex agent definitions (hand ports of Claude agents)
- `codex/skills/<name>/...` — Codex skill definitions (hand ports of Claude skills)
- `codex/files/<name>` — verbatim files copied to/from the `~/.codex` root (e.g. `AGENTS.md`)
- `codex/config/managed.toml` — repo-managed subset of Codex config (`config.toml`)
- `codex/manifest.json` — Codex agents, skills, files, and managed config keys
- `codex/scripts/sync.py` — Codex save/install/diff logic (Python, run via `uv run --script`)
- `codex/Makefile` — Codex `save` / `install` / `diff` targets
- `pi/files/<name>` — verbatim files copied to/from the `~/.pi/agent` root (e.g. `AGENTS.md`)
- `pi/config/managed-settings.json` — repo-managed subset of pi settings (`settings.json`)
- `pi/manifest.json` — pi files and managed settings keys
- `pi/scripts/sync.py` — pi save/install/diff logic (Python, run via `uv run --script`)
- `pi/scripts/bootstrap.sh` — installs pi from `pi/vendor/pi` (lockfile) after deploying pi-censor and pi-web from the `pi/vendor/pi-censor` and `pi/vendor/pi-web` submodules
- `pi/Makefile` — pi `bootstrap` / `save` / `install` / `diff` targets
- `goniec/scripts/bootstrap.sh` — builds goniec from the `goniec/vendor/goniec` submodule with `cargo install --locked`
- `goniec/scripts/install-daemon.sh` — installs the daemon's systemd user unit (`goniec/files/goniec.service`, copied) and runs `goniec install-hooks`
- `goniec/Makefile` — goniec `bootstrap` / `install-daemon` / `diff` targets
- `private/` — the private companion repo `claude-setup-private` (submodule, `update = none`, fetched with `make get-private`)
- `private/mcp/` — sync for Claude Code's user-scope MCP servers (`servers.json`, `sync-mcp.py`)
- `Makefile.local.example` — template for the gitignored `Makefile.local`, which holds machine-specific targets (extra push remotes, deploy hosts)

## Rules

### Public and private

- This repo is public. Nothing that names internal hosts, addresses, private services or secrets may be committed here. It goes in `private/` instead.
- No secret values go in either repo. Configs name secrets for `rosa` (for example `rosa header NAME`), which supplies them at run time.
- Commit in `private/` directly. Its pinned SHA in this repo is deliberately not maintained (`ignore = all`), so there is no gitlink bump to make.

### Claude sync

- `uv` is required for Claude sync commands.
- When adding or removing an agent, skill, file, or managed settings key, update `scripts/manifest.json` first, then run `make save`.
- Keep `agents`, `skills`, `files`, and `managed_settings_keys` in `scripts/manifest.json` alphabetically sorted.
- `files` entries are paths relative to the `~/.claude` root; they are stored verbatim under `claude/files/`.
- Managed Claude settings keys are currently: `disableAgentView`, `idleCompaction`, `permissions`, `showThinkingSummaries`, `statusLine` (in `settings.json`).
- Do not edit files under `claude/` by hand; always edit in `~/.claude` and `make save`.

### OpenCode sync

- `uv` is required for OpenCode sync commands.
- When adding or removing an OpenCode command, skill, or managed config key, update `opencode/manifest.json` first, then run `cd opencode && make save`.
- Keep `commands`, `skills`, and `managed_config_keys` in `opencode/manifest.json` alphabetically sorted.
- Managed OpenCode config keys are currently: `agent`, `default_agent`, `plugins` (in `opencode.json`) and `keybinds` (in `cli.json`).
- Do not edit files under `opencode/commands/`, `opencode/skills/`, or `opencode/config/managed.json` by hand; always edit in `~/.config/opencode` and run `cd opencode && make save`.

### Codex sync

- `uv` is required for Codex sync commands.
- When adding or removing a Codex agent, skill, file, or managed config key, update `codex/manifest.json` first, then run `cd codex && make save`.
- Keep `agents`, `files`, `managed_config_keys`, and `skills` in `codex/manifest.json` alphabetically sorted.
- Managed Codex config keys are dotted paths into `config.toml`. They are currently: `features.daemon_auto_start`, `model`, `model_reasoning_effort`.
- Codex agents and skills are hand ports, not copies of the Claude ones. See `codex/README.md` for what a port changes.
- Do not edit files under `codex/agents/`, `codex/skills/`, `codex/files/`, or `codex/config/managed.toml` by hand; always edit in `~/.codex` and run `cd codex && make save`.

### pi

- `uv` is required for pi sync commands.
- When adding or removing a pi file or managed settings key, update `pi/manifest.json` first, then run `cd pi && make save`.
- Keep `files` and `managed_settings_keys` in `pi/manifest.json` alphabetically sorted.
- Managed pi settings keys are top-level keys of `settings.json`. They are currently: `defaultProjectTrust`, `enableInstallTelemetry`, `extensions`.
- The model keys of `settings.json` (`defaultProvider`, `defaultModel`, `enabledModels`, `compaction.modelOverrides`) and `models.json` belong to the private companion. Never add them here.
- Do not edit files under `pi/files/` or `pi/config/` by hand; always edit in `~/.pi/agent` and run `cd pi && make save`.
- pi is installed only by `cd pi && make bootstrap`, which deploys pi-censor first. Update pi by bumping `pi/vendor/pi/package-lock.json`, and pi-censor by bumping the `pi/vendor/pi-censor` submodule. Never run `pi update` or `npm i -g`.

### goniec

- goniec is installed by `cd goniec && make bootstrap`, and its daemon by `make install-daemon`.
- `goniec install-hooks` owns goniec's hook entries in `~/.claude/settings.json`. Never add `hooks` to the Claude managed settings keys.
- Do not edit `goniec/files/goniec.service` without reading why each setting is there (see `goniec/README.md`).

### Submodule bumps

- goniec (`goniec/vendor/goniec`), pi-censor (`pi/vendor/pi-censor`) and pi-web (`pi/vendor/pi-web`) are updated by bumping their submodule. Their sessions send bump requests to the claude-setup session.
- Review every bump before it lands: read the new commits, with attention to the permission gate, the approval flow and pi's gate. Commit the bump only after the user agrees.
