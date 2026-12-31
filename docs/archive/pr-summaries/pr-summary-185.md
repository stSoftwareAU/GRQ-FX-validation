## Summary

Port the SBOM generator to standard-library Python and run it from sbom.yml.
Retain the TypeScript assertions through a temporary adapter. Stage 3 of six.

Part of #185

## Spec

### Intent and Rationale

- Follow #184's separate logic and test PRs; preserve the delivered version guard.
- Keep browser checksums and Deno inventory while the Deno dependencies remain.

### Essential Design Decisions

- `scripts/gen-sbom.py` owns assembly, parsing and component ordering.
  Version extraction reuses `helpers/version_check.py::extract_version_refs`.
- Required input reads, JSON parsing and output writes fail visibly instead of
  silently producing an incomplete inventory. Only the tool provenance changes.
- The temporary adapter needs the narrowly scoped `--allow-run=python3`
  permission in local and CI Deno tests. Remove it after the tests migrate.

### Undiscoverable Facts

- Intent revalidation: unverified — reviewed Develop@902f55cba64c — since
  2026-12-27T02:35:42Z (issue opened). Classification: partially superseded.
  Executor REST checks resolved the eight named paths and INTENT.md:
  only 60c132a (#191 including #192) touched them; INTENT.md returned 404.
  That commit satisfies the version-guard, unittest and ci.yml scope.
- #184: Move GRQ-FX-validation off Deno. #185: Move the version check, SBOM and
  local server to Python. #191 and #192 are merged. Reviewer agents were not
  dispatched because this executor was explicitly instructed not to delegate.

## Evidence

CLI and test tooling changes; HTML changes only release stamps.
The original generator and Python produced identical ordered component objects:
Deno std 0.208.0, Bootstrap 5.3.3, Chart.js 4.5.0 and the date-fns adapter 3.0.0.
The comparison included identities, versions, references and checksums.

```mermaid
flowchart LR
    Workflow[sbom.yml] --> Python[gen-sbom.py]
    Inputs[deno.lock and browser sources] --> Python
    Python --> Artefact[sbom.cdx.json]
    Tests[Existing TypeScript assertions] --> Bridge[Temporary adapter]
    Bridge --> Python
```

## Acceptance Criteria

- **partial** — The existing tests for each pass against the Python. — evidence:
  `tests/gen-sbom.test.ts`: 20 passed; `tests/test_version_guard.py`: 22 passed.
  Reason: the SBOM unittest migration and server logic/test ports remain.
- **met** — A pull request with no version change is still refused. — evidence:
  `tests/version-guard-workflow.test.js::workflow command refuses an app-shell change without a bump`.
- **met** — The browser part of the SBOM is unchanged. — evidence: original
  generator/Python comparison of complete ordered component arrays described above.

## Standards Review

Direct review: standard-library Python, explicit staged files, preserved behaviour
assertions, isolated CLI fixtures, failure propagation. No independent review claimed.

## Test Plan

- `tests/gen-sbom.test.ts`: all original 19 cases retained, plus a long non-CDN
  URL case. They failed with the absent Python owner and pass after the port.
  Only the import and expected generator provenance name change.
- `tests/sbom-workflow.test.js`: executes the actual workflow command, checks exact
  inventory/checksum output, rejects retired, commented, missing and unsuccessful
  generation commands; checks missing inputs, invalid JSON/shape and output failures.
  The obsolete Deno installation assertion is replaced by Python execution coverage.
- `tests/deno-quality-workflow.test.js`: accepts the Python bridge permission and
  rejects missing/unrelated permissions. Existing checks remain.
- YAML layouts cover inline and literal commands, intervening comments and step names.
  The changed wiring validator polices sbom.yml: base Deno command rejected, head
  Python command accepted; zero false positives or negatives in that two-file corpus.
- Full `timeout 120 ./quality.sh < /dev/null` with CI unset: passed, 22 Python,
  350 JavaScript and 75 TypeScript tests, including unchanged-version refusals,
  valid bumps and non-shell exemptions. Deno lint/check/fmt, actionlint and diff
  checks passed. No dependency manifest or rule copies changed in this increment.

## Merge verification

Hosted CI and independent review pending. Skipped: reviewer agents (explicit
no-delegation instruction). Remaining scope: SBOM test migration, server logic
and server test migration; no known local failure.
