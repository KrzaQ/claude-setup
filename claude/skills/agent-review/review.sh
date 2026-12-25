#!/usr/bin/env bash
# Reviews a change with another agent: one run per dimension.
# usage: review.sh -a <agent> [-m <model>] -C <worktree> (-r <range> | -u) [-d <dir>] -o <output dir> [dimension...]
#
# To add an agent, add it to `agents` and write run_<agent>. The function gets
# the prompt file and the answer file. The agent must not be able to change
# files. Works with the bash 3.2 of macOS.
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
usage="usage: review.sh -a <agent> [-m <model>] -C <worktree> (-r <range> | -u) [-d <dir>] -o <output dir> [dimension...]"
agents="codex claude pi"
all="correctness security stability memory performance compatibility conventions tests message"
agent='' model='' worktree=. range='' uncommitted='' extra='' out=''

# Codex runs commands in a read-only sandbox.
run_codex() {
    codex exec --ephemeral -s read-only -C "$worktree" ${model:+-m "$model"} -o "$2" - < "$1"
}

# Claude and pi have no such sandbox, so they get tools that only read.
# Claude's safe mode also keeps the user's hooks and MCP servers out.
run_claude() {
    claude -p --safe-mode --no-session-persistence --permission-mode dontAsk \
        --tools Read,Grep,Glob --add-dir "$out" ${extra:+"$extra"} ${model:+--model "$model"} < "$1" > "$2"
}

run_pi() {
    pi -p --no-session --no-extensions --no-skills --tools read,grep,find,ls ${model:+--model "$model"} < "$1" > "$2"
}

die() { echo "review.sh: $*" >&2; exit 2; }

while getopts "a:m:C:r:ud:o:" option; do
    case "$option" in
        a) agent="$OPTARG" ;;
        m) model="$OPTARG" ;;
        C) worktree="$OPTARG" ;;
        r) range="$OPTARG" ;;
        u) uncommitted=1 ;;
        d) extra="$OPTARG" ;;
        o) out="$OPTARG" ;;
        *) die "$usage" ;;
    esac
done
shift $((OPTIND - 1))
# shellcheck disable=SC2086
[ $# -gt 0 ] || set -- $all

case " $agents " in *" ${agent:-none} "*) ;; *) die "give -a with one of: $agents" ;; esac
command -v "$agent" >/dev/null || die "$agent is not installed"
[ -n "$out" ] || die "-o is missing"
[ -n "$range$uncommitted" ] || die "give -r <range> or -u"
[ -z "$range" ] || [ -z "$uncommitted" ] || die "-r and -u exclude each other"
if [ -n "$extra" ]; then extra="$(cd "$extra" && pwd)"; fi
for dimension in "$@"; do
    [ -f "$here/prompts/$dimension.txt" ] || die "unknown dimension: $dimension (known: $all)"
done

mkdir -p "$out/$agent"
out="$(cd "$out" && pwd)"
cd "$worktree"
worktree="$(git rev-parse --show-toplevel)"
cd "$worktree"
project="$HOME/.claude/agent-review/$(basename "$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")")"

# The agents without a shell cannot ask git, so the change is in a file.
diff_file="$out/$agent/change.diff"
if [ -n "$range" ]; then
    [ -n "$(git log --format=%h -1 "$range" --)" ] || die "the range $range has no commits"
    { git log --stat "$range" --; echo; git diff "$range" --; } > "$diff_file"
    change="The change is the commit range $range."
else
    [ -n "$(git status --porcelain)" ] || die "there is no uncommitted work"
    { git status --short --untracked-files=all; echo; git diff HEAD --; } > "$diff_file"
    change="The change is the uncommitted work. Read the untracked files (\`??\`) too."
fi

# Prints the files that exist, each with an empty line after it.
show() {
    local file
    for file in "$@"; do
        if [ -f "$file" ]; then cat "$file"; echo; fi
    done
}

prompt() {
    printf 'You review a change in the source tree at %s. %s\n' "$worktree" "$change"
    printf 'The commit messages and the whole diff are in %s. Read all of that file first.\n' "$diff_file"
    show "$here/prompts/_header.txt" "$project/_header.txt"
    if [ -f "$out/context.txt" ] || [ -f "$out/context-$1.txt" ]; then
        printf 'What the change does, and what to look at:\n'
        show "$out/context.txt" "$out/context-$1.txt"
    fi
    printf 'Dimension:\n'
    show "$here/prompts/$1.txt" "$project/$1.txt"
}

review() {
    local base="${out:?}/${agent:?}/${1:?}"
    # An old answer must not pass for a new one.
    rm -f "${base:?}.md"
    prompt "$1" > "$base.prompt"
    if "run_$agent" "$base.prompt" "$base.md" > "$base.log" 2>&1 && [ -s "$base.md" ]; then
        echo "$1: done after ${SECONDS}s, $base.md"
    else
        echo "$1: FAILED, $base.log"
        return 1
    fi
}

failed=0
if [ "$agent" = pi ]; then
    # A local model answers one request at a time.
    for dimension in "$@"; do review "$dimension" || failed=1; done
else
    pids=''
    for dimension in "$@"; do
        review "$dimension" &
        pids="$pids $!"
    done
    for pid in $pids; do wait "$pid" || failed=1; done
fi
exit "$failed"
