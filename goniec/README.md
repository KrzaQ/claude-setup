# goniec

Install goniec, which carries Zulip chat messages to the agent sessions on
this host, and its daemon.

## Usage

```bash
make bootstrap       # install or upgrade goniec from the pinned submodule
make install-daemon  # install the daemon's user service and goniec's Claude Code hooks
make diff            # show where the repo's unit file and the installed one disagree
```

Run commands from the `goniec/` directory.

## Bootstrap

`make bootstrap` builds `vendor/goniec` with `cargo install --locked`. It
needs Rust; dotfiles' `make bootstrap-rust` installs it. `goniec --version`
reports only the crate version, so a stamp in
`~/.local/share/goniec/.installed-commit` records the commit that was built,
and a submodule bump triggers a rebuild. `GONIEC_REPO=/path/to/goniec` builds
a working tree instead.

After a rebuild, the bootstrap restarts a running daemon without waiting:
the daemon finishes its running headless turns first, which can take
minutes.

## Daemon

`make install-daemon`:

1. Copies `files/goniec.service` to `~/.config/systemd/user/`. A copy, not a
   link into a checkout. It removes an existing link first, because copying
   onto a link would write into the file the link points at.
2. Runs `systemctl --user reenable`, so the link in `default.target.wants`
   points at the copy. It does not stop a running daemon.
3. Starts the service, and enables lingering, so the daemon runs without a
   login session.
4. Runs `goniec install-hooks`. It adds or updates only goniec's own entries
   in `~/.claude/settings.json`. claude-setup's Claude sync does not manage
   `hooks`, so the two never overwrite each other.

The unit's settings are deliberate. dotfiles' history of the unit explains
each one:

- `Restart=on-failure` with `RestartSec=5`.
- `RestartPreventExitStatus=3`: goniec exits 3 when another daemon already
  runs on the host, and a restart cannot fix that.
- `KillMode=mixed`: a stop sends SIGTERM to the daemon alone, not to the
  headless sessions it runs.
- `TimeoutStopSec=960`: a stop waits for running headless turns to finish.

### Node on hosts with nvm only

goniec's pi bots run `pi`, which starts with `#!/usr/bin/env node`. A
systemd user unit reads no shell startup files, so the unit's environment
has no Node from nvm. On a host where Node comes only from nvm, such as hr,
the bots would then fail with `env: 'node': No such file or directory`.
Before goniec runs pi bots on such a host, give the unit (or goniec's spawn
of pi) a `PATH` that includes nvm's default Node. kq has Node in
`/usr/bin`, so it needs nothing.

## Updates

Update goniec by bumping the `vendor/goniec` submodule. Review each bump
before it lands, with attention to the permission gate, the approval flow
and the pi gate.
