## Summary

Ported the PWA version-guard logic and CLI to Python's standard library.
CI passes the PR base SHA to Python; the existing TypeScript assertions call
the Python owner through a temporary adapter. Removed both retired TypeScript
implementations, updated documentation and raised the PWA version references.

Part of #185

Delivery sequence required by #184:

- [x] Version-guard logic port, retaining TypeScript assertions.
- [ ] Version-guard unittest port and adapter removal.
- [ ] SBOM logic port, retaining TypeScript assertions.
- [ ] SBOM unittest port and adapter removal.
- [ ] Local-server logic port, retaining TypeScript assertions.
- [ ] Local-server unittest port and adapter removal.

## Spec

### Intent and Rationale

- Replace the small version-guard scripts without adding dependencies or
  changing the test runner in the same PR.

### Essential Design Decisions

- `helpers/version_check.py` owns extraction, consistency and bump decisions;
  `scripts/check-version-bump.py` and `tests/version-check-adapter.ts` call it.
- Preserve the non-shell exemption, consistency checks and existing explicit
  skip when a readable diff has no base version. Unavailable diffs fail.
- Reject empty and option-like base refs before Git can reinterpret them.
- This is the first logic PR in the approved six-PR sequence. Python 3.10 or
  newer is required; the next PR removes the temporary adapter.

### Undiscoverable Facts

Supplied revalidation record:

```text
Intent revalidation: unverified — reviewed Develop@6b1dcc8f66a7 — since 2026-12-27T02:35:42Z (issue opened) — NOT verified: `accessibility.yml` is named without a directory and is not a file at the root of Develop, so it was not checked; `check-version-bump.ts` is named without a directory and is not a file at the root of Develop, so it was not checked; `ci.yml` is named without a directory and is not a file at the root of Develop, so it was not checked; `gen-sbom.ts` is named without a directory and is not a file at the root of Develop, so it was not checked; `sbom.yml` is named without a directory and is not a file at the root of Develop, so it was not checked; `server.sh` is named without a directory and is not a file at the root of Develop, so it was not checked; `server.ts` is named without a directory and is not a file at the root of Develop, so it was not checked; `version_check.ts` is named without a directory and is not a file at the root of Develop, so it was not checked
```

- **Actionable:** GitHub API history queries against the eight resolved source
  and workflow paths and `INTENT.md` returned no commits since issue creation.
  The contents API confirmed `INTENT.md` is absent on Develop.
- #184, “Move GRQ-FX-validation off Deno”, requires separate logic and test PRs
  and a version bump per PR. #185 is “Move the version check, SBOM and local
  server to Python”. Both issues were read during this run.
- Against the base TypeScript CLI, an empty base incorrectly passed; passing
  `--output=guard-output` also passed and created `guard-output...HEAD` in an
  isolated temporary repository. Both inputs now receive a specific refusal.

## Evidence

CLI changes; the HTML diff contains version stamps only.

```mermaid
flowchart LR
    CI[PR base SHA] --> CLI[Python CLI]
    CLI --> Owner[version_check.py]
    TS[Existing TypeScript assertions] --> Adapter[Temporary adapter]
    Adapter --> Owner
    Owner --> Result[Consistency and bump decision]
```

- Compared the base TypeScript owner with Python on both base and head shell
  contents: 13 references in each set, identical extraction and consistency
  results, zero false positives or false negatives on those inputs.
- Compared browser components derived from base and head HTML/service-worker
  contents using the existing SBOM generator: three identical components,
  including exact digest values. The generator itself is unchanged.

## Acceptance Criteria

These are executor assessments. Independent reviewer agents were not dispatched
because this executor was explicitly instructed, “Do not delegate”. No
independent-review provenance is claimed.

- **partial** — The existing tests for each pass against the Python. — evidence:
  `tests/version-bump-guard.test.ts` retains its 21 original tests against Python
  — reason: SBOM/server logic and the three unittest ports remain in the
  subsequent PRs required by the approved sequence.
- **met** — A pull request with no version change is still refused. — evidence:
  `tests/version-guard-workflow.test.js::workflow command refuses an app-shell
  change without a bump`; the non-shell exemption has an accepting control.
- **met** — The browser part of the SBOM is unchanged. — evidence: the component
  comparison above and passing `tests/gen-sbom.test.ts` in the quality gate.

## Standards Review

Self-review only; independent delegation was prohibited for this executor.
Checked the single Python rule owner, retired implementation removal, original
assertion preservation, argument-list subprocess calls, base-ref validation,
temporary-directory cleanup and staged paths. No secrets or new dependencies
were introduced by this port.

## Test Plan

- `tests/version-bump-guard.test.ts`: 22 passed. Preserved every original
  assertion; added malformed long inputs for each version pattern. The original
  21 passed on base, then the adapted suite failed on the absent Python module
  before implementation, and passed after the port.
- `tests/version-guard-workflow.test.js`: 10 passed. Updated the invocation
  assertion from TypeScript to Python while preserving the base-SHA requirement.
  Added real workflow-command checks in temporary Git repositories for no bump,
  consistent bump, inconsistent references, unavailable diff, invalid bases and
  the non-shell exemption. The invalid-base test failed before its guard.
- `tests/deno-quality-workflow.test.js`: existing assertions remain; added
  positive validation of Python-only subprocess permission and negative cases
  for missing or broader permission. Passed in the quality gate.
- Targeted `deno lint`, `deno fmt --check` and `deno check` passed for the adapter
  and version-guard test surface. No type-check target adjustment was needed:
  the existing test glob imports the adapter.
- `timeout 180 ./quality.sh < /dev/null`: passed, including both Node and Deno
  suites. The gate was rerun after adding the invalid-base guard.
- `python3 -B scripts/check-version-bump.py origin/Develop`: passed with the
  committed app-shell bump. Active documentation and callers use the Python
  paths; remaining references to retired paths are historical PR records.

## Deno regression avoided

Kept the existing TypeScript assertions under Deno; added no Node tooling or
dependencies. The Python implementation uses only the standard library.

## Merge verification

Required GitHub CI and code review are pending; neither is claimed as passed.

Skipped: independent reviewer agents, as explicitly instructed. Remaining work:
the five subsequent ports above. Remaining risk: the temporary adapter requires
Python wherever the Deno tests run, until the version-guard test port removes it.
