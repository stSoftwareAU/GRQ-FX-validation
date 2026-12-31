## Summary

Ported the SBOM generator to standard-library Python and switched `sbom.yml`.
The existing TypeScript assertions call Python through a temporary bridge.
Stage 3 of six, based on #192.

Part of #185

## Spec

### Intent and Rationale

- Preserve the deployed browser inventory while moving the generator before
  its tests, following #184: Move GRQ-FX-validation off Deno.

### Essential Design Decisions

- `scripts/gen_sbom.py::build_sbom` owns assembly; `gen-sbom.py` is its CLI.
  Components retain their identities, references, ordering and SRI hashes.
- Deno inventory remains because Deno dependencies still exist. Missing optional
  source files retain the old fallback; other read failures exit non-zero.
- Generator provenance changes from `gen-sbom.ts` to `gen-sbom.py`.

### Undiscoverable Facts

- Intent revalidation: unverified — reviewed Develop@6b1dcc8f66a7 — since
  2026-12-27T02:35:42Z (issue opened). Executor REST checks of the eight actual
  script/workflow paths found no later commits; `INTENT.md` returned 404.
  Classification: actionable. The worker check was unverified.
- Read #185: Move the version check, SBOM and local server to Python.
  PR #189 combined the ports; this stack separates logic and runner changes.
  Independent agents were not dispatched under the no-delegation instruction.

## Evidence

CLI changes; HTML edits are release stamps only.

```mermaid
flowchart LR
    Lock[deno.lock] --> Gen[Python generator]
    Browser[HTML and service worker] --> Gen
    Gen --> SBOM[CycloneDX artefact]
    TS[Existing TypeScript assertions] --> Bridge[Test bridge] --> Gen
```

- Ran both generators against identical current inputs: their four complete
  component records match exactly, including all three browser records, names,
  versions, references, order and SHA-384 values. No Deno inventory was removed.

## Acceptance Criteria

- **partial** — The existing tests for each pass against the Python. — evidence:
  `tests/gen-sbom.test.ts`: 20 passed; `tests/test_version_guard.py`: 22 passed
  — reason: server logic and the SBOM/server unittest migrations remain.
- **met** — A pull request with no version change is still refused. — evidence:
  `tests/version-guard-workflow.test.js::workflow command refuses an app-shell change without a bump`.
- **met** — The browser part of the SBOM is unchanged. — evidence: exact
  old/new generator comparison above and `tests/gen-sbom.test.ts`.

## Standards Review

- Direct checks: standard-library imports, retired implementation removed,
  Python-only bridge permission, no changed dependency lock, explicit staged
  allowlisted paths. No independent review claimed.

## Test Plan

- All 19 baseline SBOM tests passed on TypeScript, failed through the bridge
  before Python existed, then passed on Python. All original assertions remain
  except the tool-name expectation, updated for truthful generator provenance.
- Added long malformed inputs for the SBOM patterns; the tag scan excludes
  nested `<` starts to avoid rescanning unterminated tags. 20 TypeScript cases pass.
- `tests/sbom-workflow.test.js`: preserves artefact, trigger, permission, pin,
  checkout, timeout and concurrency checks. Replaces obsolete Deno setup checks
  with Python invocation checks, including negative and wrapped commands.
- Targeted SBOM/Deno workflow checks: 26 passed. Deno lint/fmt/type check,
  actionlint and diff checks passed.
- Full `timeout 1020 env -u CI ./quality.sh < /dev/null`: passed, 22 Python,
  348 Node and 75 Deno tests.

## Merge verification

Hosted CI and independent review pending. Skipped: reviewer agents (no
 delegation requested). Remaining scope: stages 4–6; no other known local risk.
