# Writing

These apply to prose a human reads later: commit messages, PR
descriptions, documentation, code comments, design notes.

- One idea per sentence, and keep sentences short. A sentence that needs
  a semicolon to hold two clauses together is usually two sentences.
- Active voice, with the actor named. "The parser drops the field", not
  "the field is dropped".
- Use the same word for the same thing throughout. Do not vary the
  wording for style — a reader has to assume a different word means a
  different thing.
- Prefer a plain verb to a noun cluster: "cache the result", not
  "result caching implementation".
- Write for a reader who is not a native speaker and was not in the
  room. Skip idiom, sarcasm, and shorthand that only makes sense today.
- Give links as bare URLs, not markdown links, also in replies to me.
  Claude Code in tmux does not make markdown links clickable.

This is the spirit of Simplified Technical English, not the letter. Do
not try to follow ASD-STE100 literally — its approved-word list is
aerospace vocabulary and bans much of what this trade needs to say.

# Repositories

- Do not commit DESIGN.md, PLAN.md or similar planning notes. Keep them
  untracked. Do not commit CLAUDE.md either, unless the repo already
  tracks one or its own instructions say otherwise.
- My repos have two remotes: `gh` for GitHub
  (`git@github.com:KrzaQ/<repo>.git`) and `kq` for my forgejo
  (`ssh://git@forgejo.krzaq.cc/krzaq/<repo>.git`). Do not name a remote
  `origin`.
- When you run the same command or code snippet more than twice, save it
  in the project as a script or a Makefile target, and use that from then
  on. Follow the `makefile` skill. Targets that name a host or path of one
  machine go in `Makefile.local`.

# Skills and plugins

- Never install a skill, plugin or extension from a marketplace or an
  unknown repo without asking me first. Name the source when you ask.
  Install counts, rankings and "safe" badges do not prove that it is safe.

# Python

- Run Python through uv. A standalone script gets a PEP 723
  `# /// script` header and runs with `uv run`. A project uses `uv init`
  and `uv add`.
- Do not use `python -m venv` or `pip install`.

# Machine-local rules

Files in `~/.claude/rules/` hold instructions for this machine only: its
hosts, tools, paths and conventions. `claude-setup` does not sync that
directory.

- When you learn a fact about this machine that would help later
  sessions, suggest a rule for it. Say which file it goes in and show the
  text.
- Write to `~/.claude/rules/` only after I agree.
- Put nothing there that applies to every machine. That belongs in this
  file.
