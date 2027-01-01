## Summary

Require a PWA version bump when `docs/safe-html.js` changes. Add coverage of
versioned local assets and the real CLI, and document the corrected app-shell
list. Closes #190.

## Spec

### Intent and Rationale

- The guard passed safe-html.js-only changes as non-shell changes, leaving
  cached clients on the same asset URL. Extend the existing Python rule owner.

### Essential Design Decisions

- `helpers/version_check.py::APP_SHELL_FILES` remains the single classifier
  list; `is_app_shell_file`, `app_shell_changes` and the CLI consume it.
- Discover coverage candidates from live HTML using standard-library HTML and
  URL parsing. Check scripts and stylesheet links with a `v` query parameter;
  exclude external URLs, comments and unversioned references.
- Reuse the existing isolated Git/workflow fixture to exercise the actual CLI.

### Undiscoverable Facts

- Intent revalidation: review — reviewed Develop@10b88871279b — since 2026-12-31T12:22:19Z (issue opened) — 2 overlapping, 0 cited by an owner, 0 delivered by this issue — INCOMPLETE: `safe-card.js` is named without a directory and is not a file at the root of Develop, so it was not checked; `safe-error-banner.js` is named without a directory and is not a file at the root of Develop, so it was not checked; `safe-html.js` is named without a directory and is not a file at the root of Develop, so it was not checked
- Classification: **actionable**. Read both listed commits through the API and
  PRs #191 and #197. PR #191 retired TypeScript but retained the omission;
  PR #197 changed HTML version stamps. API history queries for the three
  actual `docs/` asset paths returned no commits since issue creation.
  `INTENT.md` is absent locally and its Develop contents API returned HTTP 404.

## Evidence

- #190: PWA version guard does not treat docs/safe-html.js as an app-shell file.
- CLI/guard change; no visual surface changed. The unchanged production Python
  code failed the new regressions before the one-entry classifier fix.

## Test Plan

- `tests/test_version_guard.py`: added
  `test_safe_html_only_change_requires_version_bump` (specific `not-bumped`
  reason and filename), `test_safe_html_change_with_consistent_bump_accepted`,
  `test_live_versioned_assets_are_app_shell_files` and
  `test_asset_discovery_ignores_external_urls_and_comments`.
  Before the fix: three failures, including the missing `docs/safe-html.js`
  and `no-app-shell-change` instead of `not-bumped`/`bumped`.
  After the fix: `python3 -B -m unittest discover -s tests -p test_version_guard.py`
  passed all 26 tests.
- `tests/version-guard-workflow.test.js`: added
  `workflow command requires a bump for a safe-html.js-only change`.
  Before the fix: the real CLI exited 0 instead of 1. After the fix:
  `node --test tests/version-guard-workflow.test.js` passed all 11 tests,
  including refusal naming the unchanged version and filename, then acceptance
  after consistent version updates. The fixture builds its own Git history.
- Existing test assertions are retained. Consistency checks, invalid-base
  handling and data-file exemptions pass through the existing regressions.
  No second classifier owner was found. The affected app-shell documentation
  list is in `VERSION_SYSTEM.md`; README and contributor guidance were checked.
- `timeout 1080 env -u CI ./quality.sh < /dev/null`: passed once, with
  74 Python, 359 Node and 44 Deno tests; no test skips reported.
  `git diff --check` passed. Named test paths were confirmed tracked.

## Merge verification

Hosted CI and routine independent review remain pending. Pushing is reserved
for the assigned execution phase. Skipped local checks: none. Remaining known
implementation risks: none.
