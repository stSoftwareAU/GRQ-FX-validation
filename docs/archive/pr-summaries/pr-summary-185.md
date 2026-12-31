## Summary

Moved the SBOM assertions to unittest and removed the temporary TypeScript
bridge. Added isolated tests of the actual generator command and its failures.
Stage 4 of six, based on #193.

Part of #185

## Spec

### Intent and Rationale

- Change the test runner separately from the generator logic as #184 requires.

### Essential Design Decisions

- Python tests call the stage-3 owner directly. The generator is unchanged.
- CLI tests copy the real scripts into isolated fixtures and validate their
  generated records, metadata and errors, with cleanup after every case.

### Undiscoverable Facts

- Intent revalidation: unverified — reviewed Develop@6b1dcc8f66a7 — since
  2026-12-27T02:35:42Z (issue opened). Executor REST checks resolved the eight
  script/workflow paths: no later commits; `INTENT.md` returned 404.
  Classification: actionable. The worker check was unverified.
- Read #184: Move GRQ-FX-validation off Deno; #185: Move the version check,
  SBOM and local server to Python. Independent agents were not dispatched
  under this executor's no-delegation instruction.

## Evidence

Test tooling changes; HTML edits contain release stamps only.

```mermaid
flowchart LR
    Gate[quality.sh] --> Unit[unittest]
    Unit --> Owner[SBOM owner]
    Unit --> CLI[Actual generator in temporary checkout]
    CLI --> JSON[CycloneDX output and error assertions]
```

## Acceptance Criteria

- **partial** — The existing tests for each pass against the Python. — evidence:
  `tests/test_sbom.py`: 20 passed; `tests/test_sbom_cli.py`: 3 passed
  — reason: the server logic and unittest ports remain in stages 5–6.
- **met** — A pull request with no version change is still refused. — evidence:
  `tests/version-guard-workflow.test.js::workflow command refuses an app-shell change without a bump`.
- **met** — The browser part of the SBOM is unchanged. — evidence: stage-3
  exact comparison; this stage changes no generator logic.

## Standards Review

- Direct checks: standard-library unittest, isolated fixtures and subprocess
  timeouts, no dropped behaviour assertions, retired test transport removed.
  No independent review claimed.

## Test Plan

- `tests/test_sbom.py`: 20 cases preserve the preceding TypeScript contracts
  for package identities, SRI conversion, deduplication, metadata and ordering.
  Added an independently readable base64 vector and literal expected ordering.
- `tests/test_sbom_cli.py`: 3 passed. Runs the real CLI; asserts complete browser
  component output, retained Deno inventory, application metadata, timestamp,
  invalid-JSON failure cause and input-read failure, with accepting controls.
- Removed `tests/gen-sbom.test.ts`, `tests/sbom-adapter.ts` and the unused generic
  Python adapter after moving their assertions. No behaviour assertion dropped.
  Removed the now-unused Deno subprocess permission and its bridge-only validator.
- The migrated cases pass on the preceding Python implementation; this is test
  runner continuity, not a new production fix or a claimed red regression.
- Full `timeout 1020 env -u CI ./quality.sh < /dev/null`: passed, 45 Python,
  347 Node and 55 Deno tests. Deno lint/fmt, actionlint and diff checks passed.

## Merge verification

Hosted CI and independent review pending. Skipped: reviewer agents (no
 delegation requested). Remaining scope: stages 5–6; no other known local risk.
