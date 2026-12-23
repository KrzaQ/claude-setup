# pi

Install pi (the pi coding agent) and sync selected pi assets between this
repo and `~/.pi/agent`. When `PI_CODING_AGENT_DIR` is set, the sync uses
that directory instead, as pi does.

## Install

`make bootstrap` installs pi and its pi-censor extension:

1. It checks for Node.js 22.19 or newer, `fd` and `rg`. When `fd` or `rg`
   is missing, pi downloads the tool's latest GitHub release, with no
   pinned version and no checksum, into `~/.pi/agent/bin`. So the bootstrap
   stops and asks you to install them from the system's package manager.
2. It deploys pi-censor from the `vendor/pi-censor` submodule with
   pi-censor's `make deploy`. pi has no permission prompts of its own, and
   pi-censor adds them. A failure here stops before pi is installed.
   `PI_CENSOR_REPO=/path/to/pi-censor` deploys a working tree instead.
   It then deploys pi-web from `vendor/pi-web`, which adds `web_search`
   (SearXNG or Exa) and `web_fetch` (plain HTTP, with arcesse as the
   fallback). `PI_WEB_REPO=/path/to/pi-web` deploys a working tree. On my
   machines, `~/.config/pi-web/config.json` sets
   `"searxngEnvFile": "~/.config/secrets/searxng.env"`, the file with the
   SearXNG URL and token. Both files are copied to each machine by hand.
   Without them, search uses Exa. pi-web uses arcesse as its browser
   fallback whenever arcesse is on `PATH`.
3. It installs the dependency tree that `vendor/pi/package-lock.json` pins,
   with `npm ci --ignore-scripts`, into `~/.local/share/pi-coding-agent`.
   It links `~/.local/bin/pi` and never replaces a `pi` that is not its own.

4. When `~/.pi/agent/models.json` is missing, it says how to create it.

pi gets its models only from `models.json`; there is no login. The file
names internal hosts, so the private companion generates it. On a new
machine, after `make bootstrap`:

```bash
make -C .. get-private                  # once per machine; needs forgejo access
make -C ../private/ollama pi-install    # models.json and the model settings keys
make install                            # this module's settings keys, AGENTS.md, extensions
```

Update pi by bumping the lockfile, and pi-censor by bumping the submodule.
Never use `pi update` or `npm i -g`: they let the transitive packages float.

## Sync scope

- Files listed in `manifest.json`, stored verbatim under `files/`
- Managed settings keys listed in `manifest.json`, taken from `settings.json`

Current tracked files:

- `AGENTS.md`
- `agents/scout.md`, `agents/worker.md`: the agents of the subagent tool.
  They name no model, so a subagent runs on the model of the session that
  calls it.
- `extensions/rules.ts`: loads `~/.pi/agent/rules/*.md` into the system
  prompt.
- `extensions/subagent/`: pi's example subagent extension, copied unchanged
  from the pinned pi version. It runs each subagent as a separate `pi -p`
  process. That process has no UI, so pi-censor there asks through the
  session that started it. When that session has no UI either, a call that
  needs the user's answer is blocked.
- `extensions/statusline.ts`: a footer in the layout of the Claude Code
  status line (`claude/files/statusline-command.sh`). Above it, a
  full-width warning shows while pi-censor is not loaded. The warning
  depends on pi-censor's `setStatus` key, `pi-censor`.
- `extensions/tasks.ts`: background tasks. `bash` gets `run_in_background`,
  and a command that runs longer than 2 minutes moves to the background by
  itself. The agent gets a message when a task ends. `/tasks` shows and stops
  tasks. A subagent and `pi -p` wait up to 10 minutes for their tasks before
  they finish, except for tasks started with `stop_on_finish`. No task
  outlives pi. `make test` tests the installed copy.
- `skills/commit/`, `skills/makefile/`: hand ports of the Claude skills.
  pi has no `when_to_use` field, so the port moves that text into
  `description`. It also drops the Claude-only fields and `$ARGUMENTS`: pi
  adds the text after `/skill:<name>` by itself.

Current managed settings keys:

- `defaultProjectTrust`
- `defaultThinkingLevel`
- `extensions`

Managed keys are top-level keys, and install replaces their whole value.
Other keys in `settings.json` belong to someone else: pi writes some itself,
and the private companion's model sync owns `defaultProvider`,
`defaultModel`, `enabledModels` and `compaction.modelOverrides`. Install
keeps them, and writes the file in one step, because pi may write it too.

Machine state is never synced: `auth.json`, `mcp-auth.json`, `trust.json`,
`sessions/`, `models-store.json` and `bin/`.

## Requirements

- `uv`, for the sync script.
- Node.js 22.19 or newer, `fd` and `rg`, for the bootstrap.

## Usage

```bash
make bootstrap # install or upgrade pi, after deploying pi-censor
make save      # copy managed files/settings from ~/.pi/agent into repo
make install   # apply managed files/settings from repo into ~/.pi/agent
make diff      # show differences between repo and ~/.pi/agent
```

Run commands from the `pi/` directory.
