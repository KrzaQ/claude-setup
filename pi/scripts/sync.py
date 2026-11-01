#!/usr/bin/env python3
# /// script
# requires-python = ">=3.11"
# dependencies = []
# ///
from __future__ import annotations

import argparse
import difflib
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any


REPO_DIR = Path(__file__).resolve().parents[1]
MANIFEST_PATH = REPO_DIR / "manifest.json"
REPO_FILES_DIR = REPO_DIR / "files"
REPO_SETTINGS_PATH = REPO_DIR / "config" / "managed-settings.json"

# pi reads PI_CODING_AGENT_DIR when it is set, so the sync follows it too.
LIVE_DIR = Path(os.environ.get("PI_CODING_AGENT_DIR") or Path.home() / ".pi" / "agent")
LIVE_SETTINGS_PATH = LIVE_DIR / "settings.json"


def load_json(path: Path) -> dict[str, Any]:
    with path.open("r", encoding="utf-8") as f:
        data = json.load(f)
    if not isinstance(data, dict):
        raise ValueError(f"Expected JSON object in {path}")
    return data


def render_json(data: dict[str, Any]) -> str:
    return json.dumps(data, indent=2, ensure_ascii=False) + "\n"


def write_text(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8", newline="\n")


def write_atomic(path: Path, text: str) -> None:
    # pi writes settings.json itself, so a reader must never see a half-written
    # file. The replacement keeps the mode of the file it replaces.
    path.parent.mkdir(parents=True, exist_ok=True)
    mode = path.stat().st_mode & 0o777 if path.exists() else 0o644
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=f".{path.name}.")
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as f:
            f.write(text)
        os.chmod(tmp, mode)
        os.replace(tmp, path)
    except BaseException:
        os.unlink(tmp)
        raise


def load_string_list(manifest: dict[str, Any], key: str) -> list[str]:
    items = manifest.get(key)
    if not isinstance(items, list) or not all(isinstance(item, str) for item in items):
        raise ValueError(f"manifest.json: '{key}' must be a list of strings")
    if items != sorted(items):
        raise ValueError(f"manifest.json: '{key}' must be alphabetically sorted")
    if len(items) != len(set(items)):
        raise ValueError(f"manifest.json: '{key}' contains duplicates")
    return items


def load_manifest() -> tuple[list[str], list[str]]:
    manifest = load_json(MANIFEST_PATH)
    files = load_string_list(manifest, "files")
    managed_keys = load_string_list(manifest, "managed_settings_keys")
    return files, managed_keys


# Managed keys are top-level keys of settings.json. The other keys belong to
# someone else: the private companion's model sync, or pi itself.
def extract_managed(settings: dict[str, Any], managed_keys: list[str]) -> dict[str, Any]:
    return {key: settings[key] for key in managed_keys if key in settings}


def copy_file(src: Path, dst: Path) -> None:
    dst.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(src, dst)


def save() -> None:
    files, managed_keys = load_manifest()

    for file in files:
        src = LIVE_DIR / file
        dst = REPO_FILES_DIR / file
        if src.is_file():
            copy_file(src, dst)
            print(f"saved files/{file}")
        else:
            print(f"WARN: {src} not found, skipping", file=sys.stderr)

    if LIVE_SETTINGS_PATH.is_file():
        managed = extract_managed(load_json(LIVE_SETTINGS_PATH), managed_keys)
        write_text(REPO_SETTINGS_PATH, render_json(dict(sorted(managed.items()))))
        print("saved config/managed-settings.json")
    else:
        print(f"WARN: {LIVE_SETTINGS_PATH} not found, skipping", file=sys.stderr)


def install() -> None:
    files, managed_keys = load_manifest()

    for file in files:
        src = REPO_FILES_DIR / file
        dst = LIVE_DIR / file
        if src.is_file():
            copy_file(src, dst)
            print(f"installed files/{file}")
        else:
            print(f"WARN: {src} not found in repo, skipping", file=sys.stderr)

    if REPO_SETTINGS_PATH.is_file():
        managed = load_json(REPO_SETTINGS_PATH)
        live = load_json(LIVE_SETTINGS_PATH) if LIVE_SETTINGS_PATH.is_file() else {}

        # A key that is already there keeps its place, so pi's own order of
        # keys does not churn.
        for key in managed_keys:
            if key in managed:
                live[key] = managed[key]
            else:
                print(
                    f"WARN: managed settings key '{key}' missing, leaving local value unchanged",
                    file=sys.stderr,
                )

        write_atomic(LIVE_SETTINGS_PATH, render_json(live))
        print(f"installed config/managed-settings.json into {LIVE_SETTINGS_PATH}")
    else:
        print(f"WARN: {REPO_SETTINGS_PATH} not found in repo, skipping", file=sys.stderr)


def run_diff(args: list[str], what: str) -> bool:
    result = subprocess.run(["diff", *args], check=False)
    if result.returncode == 1:
        return True
    if result.returncode != 0:
        raise RuntimeError(f"diff failed for {what}")
    return False


def diff_files(files: list[str]) -> bool:
    has_diff = False

    for name in files:
        repo = REPO_FILES_DIR / name
        live = LIVE_DIR / name
        if repo.is_file() and live.is_file():
            args = ["-u", str(repo), str(live)]
            args += ["--label", f"repo: files/{name}", "--label", f"live: files/{name}"]
            has_diff = run_diff(args, f"files/{name}") or has_diff
        elif repo.is_file():
            print(f"files/{name}: exists in repo but not in {LIVE_DIR}")
            has_diff = True
        elif live.is_file():
            print(f"files/{name}: exists in {LIVE_DIR} but not in repo")
            has_diff = True

    return has_diff


def diff_settings(managed_keys: list[str]) -> bool:
    has_diff = False

    if REPO_SETTINGS_PATH.is_file() and LIVE_SETTINGS_PATH.is_file():
        repo_text = render_json(dict(sorted(extract_managed(load_json(REPO_SETTINGS_PATH), managed_keys).items())))
        live_text = render_json(dict(sorted(extract_managed(load_json(LIVE_SETTINGS_PATH), managed_keys).items())))

        if repo_text != live_text:
            has_diff = True
            delta = difflib.unified_diff(
                repo_text.splitlines(keepends=True),
                live_text.splitlines(keepends=True),
                fromfile="repo: config/managed-settings.json",
                tofile=f"live: managed subset of {LIVE_SETTINGS_PATH}",
            )
            for line in delta:
                sys.stdout.write(line)
    elif REPO_SETTINGS_PATH.is_file():
        print(f"config/managed-settings.json: exists in repo but {LIVE_SETTINGS_PATH} is missing")
        has_diff = True
    elif LIVE_SETTINGS_PATH.is_file():
        if extract_managed(load_json(LIVE_SETTINGS_PATH), managed_keys):
            print(
                f"config/managed-settings.json: missing in repo but managed keys exist in {LIVE_SETTINGS_PATH}"
            )
            has_diff = True

    return has_diff


def show_diff() -> None:
    files, managed_keys = load_manifest()
    has_diff = False

    has_diff = diff_files(files) or has_diff
    has_diff = diff_settings(managed_keys) or has_diff

    if not has_diff:
        print("No differences.")


def main() -> int:
    parser = argparse.ArgumentParser(description="Sync managed pi assets")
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
