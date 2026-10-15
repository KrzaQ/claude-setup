# codex sync

Sync selected Codex assets between this repo and `~/.codex`. When
`CODEX_HOME` is set, the sync uses that directory instead, as Codex does.

## Scope

- Agent role files listed in `manifest.json`, from `agents/`
- Skills listed in `manifest.json`
- Files listed in `manifest.json`, stored verbatim under `files/`
- Managed config keys listed in `manifest.json`, taken from `config.toml`

Current tracked agents:

- `idea-generator.toml`

Current tracked skills:

- `arcesse`
- `brainstorm`
- `commit`
- `makefile`

Current tracked files:

- `AGENTS.md`

Current managed config keys:

- `features.daemon_auto_start`
- `model`
- `model_reasoning_effort`

Managed keys are dotted paths, not whole tables. Codex writes machine state
into `config.toml` itself (`[projects]`, `[tui]`), so the sync takes only the
keys it names. Install keeps the comments and key order of the live file.

## Skill ports

The skills here are hand ports of the Claude skills in `claude/skills/`, not
copies. A port changes these things:

- It keeps only `name` and `description` in the frontmatter. Codex reads
  only `description` when it picks a skill, so the Claude `when_to_use` text
  moves into `description`.
- It drops `allowed-tools`, `Task`, and `$ARGUMENTS`.
- It refers to `$name` (the Codex way to call a skill) instead of `/name`.
- An explicit-only skill (`disable-model-invocation: true` in Claude) needs
  `agents/openai.yaml` with `policy.allow_implicit_invocation: false`.

## Agent ports

An agent is a TOML file in `agents/` with `name`, `description`, and
`developer_instructions`. It ports a Claude agent from `claude/agents/`.
Claude's `tools` list has no direct equivalent. A read-only agent sets
`sandbox_mode = "read-only"` instead.

Codex has built-in `default`, `worker`, and `explorer` agents. A skill that
sends work to Claude's `codebase-researcher` or `Explore` agent uses `explorer`
in its port. Codex spawns an agent only when the user or a skill asks for one,
so a skill that uses agents must name them in its instructions.

## Requirements

- `uv` must be installed. The sync script declares `tomlkit` as an inline
  dependency, and `uv run --script` installs it.

## Usage

```bash
make save      # copy managed agents/skills/files/config from ~/.codex into repo
make install   # apply managed agents/skills/files/config from repo into ~/.codex
make diff      # show differences between repo and ~/.codex
```

Run commands from the `codex/` directory.
