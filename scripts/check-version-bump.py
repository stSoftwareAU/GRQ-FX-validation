#!/usr/bin/env python3
"""Fail-only CI guard for consistent PWA versions and app-shell version bumps.

Usage: python3 scripts/check-version-bump.py [BASE_REF]
BASE_REF defaults to origin/Develop; CI passes the pull-request base SHA.
Run from the repository root. Decision logic lives in helpers/version_check.py.
"""

from pathlib import Path
import subprocess
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from helpers.version_check import (
    VERSION_BEARING_FILES,
    app_shell_changes,
    check_consistency,
    evaluate_bump,
    extract_version_refs,
)


def git(*args: str) -> subprocess.CompletedProcess:
    return subprocess.run(
        ["git", *args], capture_output=True, text=True, encoding="utf-8",
        stdin=subprocess.DEVNULL, timeout=30, check=False,
    )


def main() -> int:
    base_ref = sys.argv[1] if len(sys.argv) > 1 else "origin/Develop"
    if not base_ref or base_ref.startswith("-"):
        print(
            "[version-guard] Invalid base ref: expected a non-empty ref, not a git option.",
            file=sys.stderr,
        )
        return 1
    diff = git("diff", "--name-only", f"{base_ref}...HEAD")
    if diff.returncode != 0:
        print(
            f"[version-guard] Could not diff against '{base_ref}'. "
            "Ensure the base ref is fetched (fetch-depth: 0). "
            + diff.stderr.strip(),
            file=sys.stderr,
        )
        return 1
    changed_shell = app_shell_changes([name.strip() for name in diff.stdout.splitlines() if name.strip()])

    files = {}
    for name in VERSION_BEARING_FILES:
        try:
            files[name] = Path(name).read_text(encoding="utf-8")
        except FileNotFoundError:
            # A missing version-bearing file is tolerated, as in the original guard.
            continue
    head = check_consistency(files)

    base_version = None
    base_paths = git("ls-tree", "--name-only", base_ref, "--", "docs/index.js")
    if base_paths.returncode != 0:
        raise OSError(f"Could not list base files: {base_paths.stderr.strip()}")
    if base_paths.stdout.strip():
        base_index = git("show", f"{base_ref}:docs/index.js")
        if base_index.returncode != 0:
            raise OSError(f"Could not read base version: {base_index.stderr.strip()}")
        refs = extract_version_refs("docs/index.js", base_index.stdout)
        base_version = refs[0]["version"] if refs else None

    result = evaluate_bump(changed_shell, base_version, head)
    if result["ok"]:
        print(f"[version-guard] PASS: {result['message']}")
        return 0
    print(f"[version-guard] FAIL\n\n{result['message']}", file=sys.stderr)
    return 1


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (OSError, UnicodeError, subprocess.TimeoutExpired) as error:
        print(f"[version-guard] FAIL: {error}", file=sys.stderr)
        sys.exit(1)
