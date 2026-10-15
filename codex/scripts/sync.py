#!/usr/bin/env python3
# /// script
# requires-python = ">=3.11"
# dependencies = ["tomlkit>=0.13"]
# ///
from __future__ import annotations

import argparse
import difflib
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Any

import tomlkit
from tomlkit.items import Item


REPO_DIR = Path(__file__).resolve().parents[1]
MANIFEST_PATH = REPO_DIR / "manifest.json"
REPO_AGENTS_DIR = REPO_DIR / "agents"
REPO_SKILLS_DIR = REPO_DIR / "skills"
REPO_FILES_DIR = REPO_DIR / "files"
REPO_CONFIG_PATH = REPO_DIR / "config" / "managed.toml"

# Codex reads CODEX_HOME when it is set, so the sync follows it too.
LIVE_DIR = Path(os.environ.get("CODEX_HOME") or Path.home() / ".codex")
LIVE_AGENTS_DIR = LIVE_DIR / "agents"
LIVE_SKILLS_DIR = LIVE_DIR / "skills"
LIVE_CONFIG_PATH = LIVE_DIR / "config.toml"

MISSING = object()


def load_json(path: Path) -> dict[str, Any]:
    with path.open("r", encoding="utf-8") as f:
        data = json.load(f)
    if not isinstance(data, dict):
        raise ValueError(f"Expected JSON object in {path}")
    return data


def load_toml(path: Path) -> tomlkit.TOMLDocument:
    return tomlkit.parse(path.read_text(encoding="utf-8"))


def write_text(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8", newline="\n")


def load_string_list(manifest: dict[str, Any], key: str) -> list[str]:
    items = manifest.get(key)
    if not isinstance(items, list) or not all(isinstance(item, str) for item in items):
        raise ValueError(f"manifest.json: '{key}' must be a list of strings")
    if items != sorted(items):
        raise ValueError(f"manifest.json: '{key}' must be alphabetically sorted")
    if len(items) != len(set(items)):
        raise ValueError(f"manifest.json: '{key}' contains duplicates")
    return items


def load_manifest() -> tuple[list[str], list[str], list[str], list[str]]:
    manifest = load_json(MANIFEST_PATH)
    agents = load_string_list(manifest, "agents")
    skills = load_string_list(manifest, "skills")
    files = load_string_list(manifest, "files")
    managed_keys = load_string_list(manifest, "managed_config_keys")
    return agents, skills, files, managed_keys


# Managed keys are dotted paths such as `features.daemon_auto_start`. Codex
# keeps machine state next to portable settings in the same tables (`[tui]`,
# `[projects]`), so the sync must be able to pick single keys out of a table.
# A key segment cannot itself contain a dot.


def get_path(doc: Any, key: str) -> Any:
    node = doc
    for part in key.split("."):
        if not isinstance(node, dict) or part not in node:
            return MISSING
        node = node[part]
    return node.unwrap() if isinstance(node, Item) else node


def set_path(doc: Any, key: str, value: Any) -> None:
    *parents, last = key.split(".")
    node = doc
    for part in parents:
        if part not in node:
            node[part] = tomlkit.table()
        node = node[part]
        if not isinstance(node, dict):
            raise ValueError(f"config.toml: '{part}' in '{key}' is not a table")
    node[last] = value


def extract_managed(doc: Any, managed_keys: list[str]) -> dict[str, Any]:
    managed: dict[str, Any] = {}
    for key in managed_keys:
        value = get_path(doc, key)
        if value is not MISSING:
            managed[key] = value
    return managed


def render_managed(managed: dict[str, Any]) -> str:
    """Render managed keys as TOML with a stable layout for repo storage."""
    nested: dict[str, Any] = {}
    for key in sorted(managed):
        *parents, last = key.split(".")
        node = nested
        for part in parents:
            node = node.setdefault(part, {})
        node[last] = managed[key]

    doc = tomlkit.document()
    fill_table(doc, nested)
    return tomlkit.dumps(doc)


def fill_table(table: Any, data: dict[str, Any]) -> None:
    # Plain values go before sub-tables. TOML would otherwise read a value
    # written after a table header as a member of that table.
    for key in sorted(k for k, v in data.items() if not isinstance(v, dict)):
        table[key] = data[key]
    for key in sorted(k for k, v in data.items() if isinstance(v, dict)):
        sub = tomlkit.table()
        fill_table(sub, data[key])
        table[key] = sub


def copy_tree_overlay(src: Path, dst: Path) -> None:
    dst.mkdir(parents=True, exist_ok=True)
    for entry in src.iterdir():
        target = dst / entry.name
        if entry.is_dir():
            shutil.copytree(entry, target, dirs_exist_ok=True)
        else:
            shutil.copy2(entry, target)


def copy_file(src: Path, dst: Path) -> None:
    dst.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(src, dst)


def save() -> None:
    agents, skills, files, managed_keys = load_manifest()

    for agent in agents:
        src = LIVE_AGENTS_DIR / agent
        dst = REPO_AGENTS_DIR / agent
        if src.is_file():
            copy_file(src, dst)
            print(f"saved agents/{agent}")
        else:
            print(f"WARN: {src} not found, skipping", file=sys.stderr)

    for skill in skills:
        src = LIVE_SKILLS_DIR / skill
        dst = REPO_SKILLS_DIR / skill
        if src.is_dir():
            copy_tree_overlay(src, dst)
            print(f"saved skills/{skill}/")
        else:
            print(f"WARN: {src} not found, skipping", file=sys.stderr)

    for file in files:
        src = LIVE_DIR / file
        dst = REPO_FILES_DIR / file
        if src.is_file():
            copy_file(src, dst)
            print(f"saved files/{file}")
        else:
            print(f"WARN: {src} not found, skipping", file=sys.stderr)

    if LIVE_CONFIG_PATH.is_file():
        managed = extract_managed(load_toml(LIVE_CONFIG_PATH), managed_keys)
        write_text(REPO_CONFIG_PATH, render_managed(managed))
        print("saved config/managed.toml")
    else:
        print(f"WARN: {LIVE_CONFIG_PATH} not found, skipping", file=sys.stderr)


def install() -> None:
    agents, skills, files, managed_keys = load_manifest()

    for agent in agents:
        src = REPO_AGENTS_DIR / agent
        dst = LIVE_AGENTS_DIR / agent
        if src.is_file():
            copy_file(src, dst)
            print(f"installed agents/{agent}")
        else:
            print(f"WARN: {src} not found in repo, skipping", file=sys.stderr)

    for skill in skills:
        src = REPO_SKILLS_DIR / skill
        dst = LIVE_SKILLS_DIR / skill
        if src.is_dir():
            copy_tree_overlay(src, dst)
            print(f"installed skills/{skill}/")
        else:
            print(f"WARN: {src} not found in repo, skipping", file=sys.stderr)

    for file in files:
        src = REPO_FILES_DIR / file
        dst = LIVE_DIR / file
        if src.is_file():
            copy_file(src, dst)
            print(f"installed files/{file}")
        else:
            print(f"WARN: {src} not found in repo, skipping", file=sys.stderr)

    if REPO_CONFIG_PATH.is_file():
        managed = load_toml(REPO_CONFIG_PATH)

        # tomlkit keeps the comments and key order of the live file. Codex
        # writes to config.toml itself, so a plain dump would churn it.
        if LIVE_CONFIG_PATH.is_file():
            live_config = load_toml(LIVE_CONFIG_PATH)
        else:
            live_config = tomlkit.document()

        for key in managed_keys:
            value = get_path(managed, key)
            if value is not MISSING:
                set_path(live_config, key, value)
            else:
                print(
                    f"WARN: managed config key '{key}' missing, leaving local value unchanged",
                    file=sys.stderr,
                )

        write_text(LIVE_CONFIG_PATH, tomlkit.dumps(live_config))
        print(f"installed config/managed.toml into {LIVE_CONFIG_PATH}")
    else:
        print(f"WARN: {REPO_CONFIG_PATH} not found in repo, skipping", file=sys.stderr)


def run_diff(args: list[str], what: str) -> bool:
    result = subprocess.run(["diff", *args], check=False)
    if result.returncode == 1:
        return True
    if result.returncode != 0:
        raise RuntimeError(f"diff failed for {what}")
    return False


def diff_skills(skills: list[str]) -> bool:
    has_diff = False

    for skill in skills:
        repo = REPO_SKILLS_DIR / skill
        live = LIVE_SKILLS_DIR / skill
        if repo.is_dir() and live.is_dir():
            args = ["-ru", str(repo), str(live)]
            args += ["--label", f"repo: skills/{skill}", "--label", f"live: skills/{skill}"]
            has_diff = run_diff(args, f"skill {skill}") or has_diff
        elif repo.is_dir():
            print(f"skills/{skill}/: exists in repo but not in {LIVE_DIR}")
            has_diff = True
        elif live.is_dir():
            print(f"skills/{skill}/: exists in {LIVE_DIR} but not in repo")
            has_diff = True

    return has_diff


def diff_single_files(names: list[str], kind: str, repo_dir: Path, live_dir: Path) -> bool:
    has_diff = False

    for name in names:
        repo = repo_dir / name
        live = live_dir / name
        if repo.is_file() and live.is_file():
            args = ["-u", str(repo), str(live)]
            args += ["--label", f"repo: {kind}/{name}", "--label", f"live: {kind}/{name}"]
            has_diff = run_diff(args, f"{kind}/{name}") or has_diff
        elif repo.is_file():
            print(f"{kind}/{name}: exists in repo but not in {LIVE_DIR}")
            has_diff = True
        elif live.is_file():
            print(f"{kind}/{name}: exists in {LIVE_DIR} but not in repo")
            has_diff = True

    return has_diff


def diff_config(managed_keys: list[str]) -> bool:
    has_diff = False

    if REPO_CONFIG_PATH.is_file() and LIVE_CONFIG_PATH.is_file():
        repo_managed = extract_managed(load_toml(REPO_CONFIG_PATH), managed_keys)
        live_managed = extract_managed(load_toml(LIVE_CONFIG_PATH), managed_keys)

        repo_text = render_managed(repo_managed)
        live_text = render_managed(live_managed)

        if repo_text != live_text:
            has_diff = True
            delta = difflib.unified_diff(
                repo_text.splitlines(keepends=True),
                live_text.splitlines(keepends=True),
                fromfile="repo: config/managed.toml",
                tofile=f"live: managed subset of {LIVE_CONFIG_PATH}",
            )
            for line in delta:
                sys.stdout.write(line)
    elif REPO_CONFIG_PATH.is_file():
        print(f"config/managed.toml: exists in repo but {LIVE_CONFIG_PATH} is missing")
        has_diff = True
    elif LIVE_CONFIG_PATH.is_file():
        if extract_managed(load_toml(LIVE_CONFIG_PATH), managed_keys):
            print(
                f"config/managed.toml: missing in repo but managed keys exist in {LIVE_CONFIG_PATH}"
            )
            has_diff = True

    return has_diff


def show_diff() -> None:
    agents, skills, files, managed_keys = load_manifest()
    has_diff = False

    has_diff = diff_single_files(agents, "agents", REPO_AGENTS_DIR, LIVE_AGENTS_DIR) or has_diff
    has_diff = diff_skills(skills) or has_diff
    has_diff = diff_single_files(files, "files", REPO_FILES_DIR, LIVE_DIR) or has_diff
    has_diff = diff_config(managed_keys) or has_diff

    if not has_diff:
        print("No differences.")


def main() -> int:
    parser = argparse.ArgumentParser(description="Sync managed Codex assets")
    parser.add_argument("command", choices=["save", "install", "diff"])
    args = parser.parse_args()

    if args.command == "save":
        save()
    elif args.command == "install":
        install()
    else:
        show_diff()

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
