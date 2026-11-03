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

This is the spirit of Simplified Technical English, not the letter. Do
not try to follow ASD-STE100 literally — its approved-word list is
aerospace vocabulary and bans much of what this trade needs to say.

# Repositories

- Do not commit DESIGN.md, PLAN.md or similar planning notes. Keep them
  untracked. A committed CLAUDE.md is sometimes fine.
- My repos have two remotes: `gh` for GitHub
  (`git@github.com:KrzaQ/<repo>.git`) and `kq` for my forgejo
  (`ssh://git@forgejo.krzaq.cc/krzaq/<repo>.git`). Do not name a remote
  `origin`.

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
