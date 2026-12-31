## Summary

Moved the 22 version-guard tests to Python unittest and removed their temporary
TypeScript bridge. The quality gate runs Python tests locally and in CI.
Stage 2 of six; based on the version-logic PR #191.

Part of #185

## Spec

### Intent and Rationale

- Preserve the assertions already passing against Python while changing their
  runner in a separate PR, as #184 requires.

### Essential Design Decisions

- `tests/test_version_guard.py` calls the existing Python owner directly.
  No version-rule implementation changes in this stage.
- `quality.sh` runs unittest before the other suites and propagates failures.
  The now-unused Deno subprocess permission and bridge validator are removed.

### Undiscoverable Facts

- Intent revalidation: unverified — reviewed Develop@6b1dcc8f66a7 — since
  2026-12-27T02:35:42Z (issue opened). Executor REST checks resolved all eight
  script/workflow paths: no subsequent commits; `INTENT.md` returned 404.
  Classification: actionable. The worker check was unverified.
- Read #184 (Move GRQ-FX-validation off Deno) and #185 (Move the version check,
  SBOM and local server to Python). Independent agents were not dispatched:
  this executor was explicitly instructed not to delegate.

## Evidence

CLI/test tooling changes; the HTML diff changes release stamps only.

```mermaid
flowchart LR
    CI[CI quality job] --> Gate[quality.sh]
    Local[Local check] --> Gate
    Gate --> Unit[Python unittest]
    Unit --> Owner[version_check.py]
```

## Acceptance Criteria

- **partial** — The existing tests for each pass against the Python. — evidence:
  `tests/test_version_guard.py`: 22 passed — reason: the SBOM and server ports
  and their unittest migrations remain in stages 3–6.
- **met** — A pull request with no version change is still refused. — evidence:
  `tests/version-guard-workflow.test.js::workflow command refuses an app-shell change without a bump`.
- **missing** — The browser part of the SBOM is unchanged. — reason: the Python
  SBOM comparison remains in stage 3.

## Standards Review

- Direct checks: all 22 migrated cases retain their behavioural assertions;
  standard-library unittest, isolated Git fixtures, failure propagation and
  explicit staged paths. No independent review claimed.

## Test Plan

- `tests/test_version_guard.py`: 22 passed, including all original 21 cases
  plus the malformed long-input case from stage 1. These are existing contracts,
  expected green against the stage-1 Python owner before the runner removal.
- Removed `tests/version-bump-guard.test.ts` and `tests/version-check-adapter.ts`
  after their assertions were transferred. No behaviour assertion was dropped.
- Removed only the obsolete bridge-permission validator from
  `tests/deno-quality-workflow.test.js`; its workflow checks remain.
- `tests/quality-sh-deno-gate.test.js` preserves local/CI Deno dispatch checks,
  now stubs Python too, asserts Python runs in both modes and verifies a Python
  failure stops later suites. Fixture directories are cleaned up.
- Targeted Node checks: 27 passed across the quality dispatch, version workflow
  and Deno workflow files. Deno lint/fmt, actionlint, ShellCheck and diff checks passed.
- Full `timeout 1020 env -u CI ./quality.sh < /dev/null`: passed, 22 Python,
  346 Node and 74 Deno tests.

## Merge verification

Hosted CI and independent review pending. Skipped: reviewer agents (no
 delegation requested). Remaining scope: stages 3–6; no other known local risk.
