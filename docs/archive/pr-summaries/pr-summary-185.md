## Summary

Move the 20 SBOM assertions to Python unittest, add actual CLI-output coverage,
and remove the temporary TypeScript adapter. Stage 4 of six, stacked on PR #197.

Part of #185

## Spec

### Intent and Rationale

- Follow #184's separate logic/tests sequence. The SBOM owner stays unchanged.

### Essential Design Decisions

- `tests/test_gen_sbom.py` loads the real generator and tests its CLI in an
  isolated directory. No TypeScript SBOM implementation or adapter remains.
- Remove the unused Deno subprocess permission after removing its consumer;
  the remaining Deno tests and repository tooling stay in place.

### Undiscoverable Facts

- Intent revalidation: unverified — reviewed Develop@902f55cba64c — since
  2026-12-27T02:35:42Z (issue opened). Classification: partially superseded.
  REST checks resolved the eight paths and INTENT.md: only 60c132a (#191
  including #192) touched them; INTENT.md returned 404. The existing version
  guard and ci.yml wiring are preserved. PR #197 supplies the Python SBOM logic.
- #184: Move GRQ-FX-validation off Deno. #185: Move the version check, SBOM and
  local server to Python. Reviewer agents were not dispatched because this
  executor was explicitly instructed not to delegate.

## Evidence

CLI/test tooling only; HTML changes only release stamps.

```mermaid
flowchart LR
    Quality[quality.sh] --> Unittest[Python unittest]
    Unittest --> Owner[gen-sbom.py]
    Unittest --> CLI[Actual CLI output]
```

## Acceptance Criteria

- **partial** — The existing tests for each pass against the Python. — evidence:
  `tests/test_gen_sbom.py`: 21 passed; `tests/test_version_guard.py`: 22 passed.
  Reason: the server logic and unittest ports remain in stages 5–6.
- **met** — A pull request with no version change is still refused. — evidence:
  `tests/version-guard-workflow.test.js::workflow command refuses an app-shell change without a bump`.
- **met** — The browser part of the SBOM is unchanged. — evidence:
  `tests/test_gen_sbom.py::test_tag_integrity`, `test_merge_prefers_hashes`,
  `test_deterministic_ordering` and `test_actual_cli_output`; the generator is
  unchanged from the original-output comparison recorded in PR #197.

## Standards Review

Direct checks: all 20 migrated cases retain their assertions, standard-library
unittest, deterministic data and isolated CLI fixtures. No independent review claimed.

## Test Plan

- `tests/test_gen_sbom.py`: 21 passed. All 20 cases from
  `tests/gen-sbom.test.ts` were transferred, including the long URL case;
  SHA conversion and ordering assertions are stronger. The extra test checks
  real CLI output, timestamp, version, component identity and exact checksum.
  These existing contracts are expected green against PR #197's Python owner;
  the focused run passed before removing the TypeScript suite.
- Removed `tests/gen-sbom.test.ts` and `tests/sbom-adapter.ts` only after that
  transfer. No behaviour assertion dropped.
- `tests/deno-quality-workflow.test.js`: obsolete bridge-permission checks now
  accept the absence of subprocess permissions and reject broad/unused grants.
  Its parsed workflow corpus is deno-quality.yml: prior bridge grant rejected,
  head accepted; zero false positives or negatives. Other workflow checks remain.
- Full `timeout 120 ./quality.sh < /dev/null` with CI unset: passed, 43 Python,
  350 JavaScript and 55 TypeScript tests, including version refusals, valid bumps
  and non-shell exemptions. Deno lint/fmt, actionlint and diff checks passed.

## Merge verification

Hosted CI and independent review pending. Skipped: reviewer agents (explicit
no-delegation instruction). Remaining scope: server logic and test ports;
no known local failure.
