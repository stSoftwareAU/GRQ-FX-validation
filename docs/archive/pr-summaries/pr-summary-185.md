## Summary

Ported the version guard to standard-library Python. The existing TypeScript
assertions call Python through a temporary test bridge. CI runs the Python CLI.
This is stage 1 of the six-PR migration required by #184.

Part of #185

## Spec

### Intent and Rationale

- Keep the logic port separate from the test port so the existing assertions
  check the replacement before their runner changes.

### Essential Design Decisions

- `helpers/version_check.py::evaluate_bump` owns the bump decision. The bridge
  contains transport and types only; the retired TypeScript owners are removed.
- Missing base-version content retains the existing exemption. Git failures
  return non-zero; empty and option-like bases are refused before invoking Git.
- Subsequent stages use stacked `milestone/issue-185-*` branches so each diff
  contains one stage and CI selects the target branch.

### Undiscoverable Facts

- Intent revalidation: unverified — reviewed Develop@6b1dcc8f66a7 — since
  2026-12-27T02:35:42Z (issue opened). The worker had not resolved the paths.
  Executor REST queries for all eight actual script/workflow paths and
  `INTENT.md` returned no subsequent commits; the contents API returned 404
  for `INTENT.md`. Classification: actionable.
- Read #184: Move GRQ-FX-validation off Deno; #185: Move the version check,
  SBOM and local server to Python. PR #189 feedback includes a reproduced
  in-root symlink MIME regression, reserved for the server stage.
- GraphQL reads were rate-limited; REST reads succeeded. Independent reviewer
  agents were not dispatched because this executor was instructed not to delegate.

## Evidence

CLI changes and release-stamp-only HTML edits; no visual behaviour changed.

```mermaid
flowchart LR
    CI[ci.yml] --> CLI[Python guard]
    TS[Existing TypeScript tests] --> Bridge[Test-only bridge]
    CLI --> Owner[version_check.py]
    Bridge --> Owner
```

## Acceptance Criteria

- **partial** — The existing tests for each pass against the Python. — evidence:
  `tests/version-bump-guard.test.ts`: 22 passed — reason: SBOM and server logic
  ports and the three unittest ports remain in the following five stages.
- **met** — A pull request with no version change is still refused. — evidence:
  `tests/version-guard-workflow.test.js::workflow command refuses an app-shell change without a bump`.
- **missing** — The browser part of the SBOM is unchanged. — reason: comparison
  against the Python replacement belongs to the SBOM logic stage.

## Standards Review

- Direct checks: standard-library imports, argument-list subprocess calls,
  least-privilege Python bridge permission, preserved TypeScript assertions,
  explicit staged paths and retired-owner removal. No independent review claimed.

## Test Plan

- Baseline: all 21 original version tests passed. Redirecting them to the bridge
  before Python existed failed with ImportError; after implementation 22 passed.
- Retained all original assertions in `tests/version-bump-guard.test.ts`; added
  long malformed cases for the version patterns. Only import wiring changed.
- `tests/version-guard-workflow.test.js` retains PR-event and full-history
  checks; its command check now requires Python and a quoted base SHA. Added
  real Git fixture tests for no bump, consistent bump, inconsistency, missing
  base (including the Git cause), invalid bases and non-shell changes.
- `tests/deno-quality-workflow.test.js` adds positive and negative checks for
  the Python-only subprocess permission. Both affected Node files: 24 passed.
- `timeout 1020 env -u CI ./quality.sh < /dev/null`: passed, 346 Node and 96
  Deno tests. Deno lint, format and targeted type checks, actionlint on both
  changed workflows, ShellCheck and `git diff --check` passed.
- No twinned version-rule owner remains; workflow command checks are updated.

## Merge verification

Hosted CI and independent review remain pending. Skipped: reviewer agents
(no delegation requested). Remaining acceptance scope: the other five stages;
no other known risk from the local checks.
