"""Pure version extraction, consistency and bump decisions for the PWA guard.

The app-shell list excludes daily data and configuration files. Version-bearing
files mirror index.js's VERSION through cache-busting URLs, the display span
and service-worker cache names. Callers supply their contents; this module does
no I/O.
"""

import re


VERSION_BEARING_FILES = (
    "docs/index.js",
    "docs/index.html",
    "docs/sw.js",
    "docs/sw-register.js",
)

APP_SHELL_FILES = (
    "docs/index.html",
    "docs/index.js",
    "docs/sw.js",
    "docs/sw-register.js",
    "docs/styles.css",
    "docs/safe-card.js",
    "docs/safe-error-banner.js",
    "docs/safe-html.js",
    "docs/yahoo-validate.js",
)

REMEDIATION = (
    "Bump the VERSION constant in docs/index.js and mirror it into docs/index.html "
    "(?v= query strings and the version span), docs/sw-register.js (sw.js?v=) and "
    "docs/sw.js (grq-fx-... cache names). Install the pre-commit hook with "
    "./setup-hooks.sh to auto-increment, or edit the version by hand."
)


def is_valid_semver(version: str) -> bool:
    """Whether version is a bare major.minor.patch string."""
    return re.match(r"^[0-9]+\.[0-9]+\.[0-9]+$", version) is not None


def is_app_shell_file(file_path: str) -> bool:
    return file_path.removeprefix("./").strip() in APP_SHELL_FILES


def app_shell_changes(changed_files: list[str]) -> list[str]:
    return [name for name in changed_files if is_app_shell_file(name)]


def extract_version_refs(filename: str, content: str) -> list[dict]:
    """Extract the constant, asset queries, display span and cache names."""
    refs = []
    constant = re.search(r"const\s+VERSION\s*=\s*[\"']([^\"']+)[\"']", content)
    if constant:
        refs.append({"source": f"{filename} VERSION constant", "version": constant[1]})

    # Start at a token boundary so a long unmatched asset name is scanned once.
    for match in re.finditer(
        r"(?<![A-Za-z0-9_.-])([A-Za-z0-9_.-]+\.(?:js|css))\?v=([0-9]+\.[0-9]+\.[0-9]+)",
        content,
    ):
        refs.append({"source": f"{filename} {match[1]}?v=", "version": match[2]})

    span = re.search(r'<span id="version">\s*v?([0-9]+\.[0-9]+\.[0-9]+)\s*</span>', content)
    if span:
        refs.append({"source": f"{filename} version span", "version": span[1]})

    for match in re.finditer(r"grq-fx-(?:[a-z]+-)?v([0-9]+\.[0-9]+\.[0-9]+)", content):
        refs.append({"source": f"{filename} cache name", "version": match[1]})
    return refs


def collect_version_refs(files: dict[str, str]) -> list[dict]:
    return [ref for name, content in files.items() for ref in extract_version_refs(name, content)]


def check_consistency(files: dict[str, str]) -> dict:
    """Check references against the first VERSION constant, or first reference."""
    refs = collect_version_refs(files)
    if not refs:
        return {
            "consistent": False, "version": None, "refs": refs, "mismatches": [],
            "message": "No version references found in the app-shell files.",
        }

    invalid = [ref for ref in refs if not is_valid_semver(ref["version"])]
    if invalid:
        detail = "\n".join(
            f"  - {ref['source']}: '{ref['version']}' is not a valid major.minor.patch version"
            for ref in invalid
        )
        return {
            "consistent": False, "version": None, "refs": refs, "mismatches": invalid,
            "message": f"Malformed version reference(s):\n{detail}",
        }

    canonical = next(
        (ref["version"] for ref in refs if "VERSION constant" in ref["source"]),
        refs[0]["version"],
    )
    mismatches = [ref for ref in refs if ref["version"] != canonical]
    if not mismatches:
        return {
            "consistent": True, "version": canonical, "refs": refs, "mismatches": [],
            "message": f"All {len(refs)} version references are consistent at {canonical}.",
        }

    detail = "\n".join(
        f"  - {ref['source']}: {ref['version']} (expected {canonical})" for ref in mismatches
    )
    return {
        "consistent": False, "version": None, "refs": refs, "mismatches": mismatches,
        "message": (
            f"Inconsistent version references (expected {canonical} from docs/index.js VERSION constant):\n"
            f"{detail}"
        ),
    }


def evaluate_bump(changed_app_shell_files: list[str], base_version: str | None, head: dict) -> dict:
    """Require consistency, and a different version when the app shell changes."""
    if not head["consistent"]:
        return {
            "ok": False, "reason": "inconsistent",
            "message": f"{head['message']}\n\n{REMEDIATION}",
        }
    if not changed_app_shell_files:
        return {
            "ok": True, "reason": "no-app-shell-change",
            "message": "No app-shell files changed; a version bump is not required.",
        }
    if base_version is None:
        return {
            "ok": True, "reason": "no-base-version",
            "message": (
                "Could not read the base-branch version; skipping the not-bumped check "
                f"(working tree is internally consistent at {head['version']})."
            ),
        }
    if head["version"] == base_version:
        changed = "\n".join(f"  - {name}" for name in changed_app_shell_files)
        return {
            "ok": False, "reason": "not-bumped",
            "message": (
                f"App-shell files changed but the PWA version is still {base_version}.\n"
                f"Changed app-shell files:\n{changed}\n\n{REMEDIATION}"
            ),
        }
    return {
        "ok": True, "reason": "bumped",
        "message": f"App-shell changed and version bumped from {base_version} to {head['version']}.",
    }
