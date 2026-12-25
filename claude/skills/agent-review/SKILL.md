---
description: Review a code change with another agent (Codex, Claude, or pi with a local model), one focused question per dimension (correctness, security, stability, memory, performance, compatibility, conventions, tests, message), then check and merge the findings.
when_to_use: When the user asks another agent or model for a code review ("review this with codex", "let claude and codex check the branch", "review it locally with pi", "/agent-review"), or for a second opinion on a diff. Not for a review that you do yourself.
argument-hint: the agent and what to review — a range, commit, branch or "uncommitted" (optional — codex and the current work if blank)
---

Review a change with another agent. Each dimension is its own run with one
focused question, so that no question gets lost among the others.

In a voice message, "kodeks" means Codex.

## Agents

| Agent | Use it for | Limits |
|---|---|---|
| `codex` | the default | sends the code to OpenAI |
| `claude` | a second opinion next to Codex | sends the code to Anthropic; it reads files but runs no commands |
| `pi` | code that must stay on the user's machines, if its model is local | it reads files but runs no commands; its runs go one after another |

Use the agent that the user names. Two agents double the cost, so run a
second one only when the user asks. `-m <model>` picks another model than the
agent's default.

## Steps

1. **Pick the change.** Use what the user named. Otherwise take the commits
   that are not in the main branch yet, or the uncommitted work when there
   are none. Say which one you took.
2. **Pick the dimensions.** Run every one that can apply, and say which ones
   you skipped and why. A change only in documentation needs no `memory`.
3. **Write the context.** Make an output directory outside the repo, in the
   scratchpad. Write `context.txt` there: a few lines on what the change does
   and what to look at. For a dimension that needs its own hint, write
   `context-<dimension>.txt` too. State facts. Do not say that the change is
   correct, because that can sway the reviewer.
4. **Run the script in the background.** A review takes many minutes.

   ```
   bash ${CLAUDE_SKILL_DIR}/review.sh -a <agent> -C <worktree> -r <range> -o <output dir> <dimension>...
   ```

   `-r` takes a git range such as `main..HEAD`. For one commit, use
   `<sha>^..<sha>`. For uncommitted work, use `-u` instead of `-r`. Without
   dimensions, the script runs all of them. For two agents, start the script
   twice with the same output directory. `-d <dir>` names a directory outside
   the repo that the reviewer needs, such as the documentation of a library.
   Without it, Claude cannot read there.
5. **Report.** Read `<output dir>/<agent>/<dimension>.md` for each dimension,
   and `<dimension>.log` when a run failed. Say which runs failed.

## Dimensions

| Name | Question |
|---|---|
| `correctness` | does the change do what its message says, root cause, the same bug elsewhere, edge cases, error paths |
| `security` | untrusted input, bounds, injection, secrets, permissions |
| `stability` | threads, locks, events, reentrancy, processes, state after a failure |
| `memory` | leaks, object lifetime, handles and other resources |
| `performance` | hot paths, complexity, repeated work, blocking calls |
| `compatibility` | public interfaces, saved formats, old data, platforms |
| `conventions` | the rules of the repo, existing helpers, the style of the code around it |
| `tests` | does a test fail without the change, coverage of new paths |
| `message` | commit messages, documentation and comments that match the code |

## The report

- Merge the findings that several dimensions or agents share. Say which
  agent found what when there are two.
- Check each finding in the code yourself, and reproduce it when that is
  cheap. The reviewer can be wrong. Say for each one whether it is real, and
  what you would do about it.
- Put the real ones first, by severity. List the false ones in one line each.
- Do not change code until the user decides.

## Rules

- No reviewer can change files, build, or run tests that write files. A claim
  that needs a run is yours to check.
- The reviewer reads the files around the diff from the worktree. When the
  worktree has other work in it, or HEAD is not the end of the range, make a
  clean one with `git worktree add --detach <dir> <sha>`, and remove it
  afterwards.
- When the repo belongs to a customer or an employer, and nothing says that
  the agent is allowed there, ask before you send the code out. Offer `pi`
  when its model is local.

## Questions for one project

A project can add to the questions. The script appends
`~/.claude/agent-review/<repo>/<dimension>.txt` to the question of that
dimension, and `_header.txt` from there to every prompt. `<repo>` is the
directory name of the main checkout. Keep internal details there and out of
this skill.
