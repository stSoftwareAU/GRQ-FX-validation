## Summary

Replace the local TypeScript server with standard-library Python, update the
launcher and accessibility workflow, and retain the TypeScript assertions through
a temporary bridge. Stage 5 of six, stacked on PR #198.

Part of #185

## Spec

### Intent and Rationale

- Preserve the server's routes, MIME types, cache headers and error bodies while
  keeping logic and test-runner migration in separate PRs, as #184 requires.
- Validate symlink targets without losing the requested asset's MIME type.

### Essential Design Decisions

- `helpers/server.py::get_file_path` normalises the whole joined path before
  resolving symlinks, then checks containment. Reads use that resolved target;
  `handle_request` chooses MIME from `requested_asset`, preserving CSS aliases
  to extensionless in-root targets (PR #189 review).
- The server binds to loopback. The launcher uses exec; accessibility waits via
  bounded curl retries, propagates scan failures and reaps the server on exit.
- Retire helpers/server.ts and its typecheck target. Keep Deno dependencies and
  tooling; the temporary bridge needs Python subprocess and fixture-write access.
- Remove accessibility's post-merge push scan to satisfy the supplied workflow
  rule requiring checks before merge. Add server/launcher PR path filters.

### Undiscoverable Facts

- Intent revalidation: unverified — reviewed Develop@902f55cba64c — since
  2026-12-27T02:35:42Z (issue opened). Classification: partially superseded.
  REST checks resolved all eight paths and INTENT.md: only 60c132a (#191
  including #192) touched them; INTENT.md returned 404. The version guard
  and ci.yml wiring are preserved; PRs #197–#198 supply the SBOM ports.
- #184: Move GRQ-FX-validation off Deno. #185: Move the version check, SBOM and
  local server to Python. PR #189 is closed and its abandoned implementation
  was not restored. No reviewer agents: this executor may not delegate.

## Evidence

Backend/tooling changes; HTML changes only release stamps. A separate comparison
against the original Develop TypeScript handler confirmed the in-root CSS symlink
returns the same 200, text/css and content in Python.

```mermaid
flowchart LR
    Launcher[server.sh] --> Python[server.py on loopback]
    CI[Accessibility workflow] --> Python
    TypeScript[Retained TypeScript assertions] --> Bridge[Temporary adapter]
    Bridge --> Python
    Python --> Bounds[Normalise then resolve and confine]
    Bounds --> Read[Read resolved target]
    Request[Requested name] --> MIME[Content-Type]
    Read --> Response[HTTP response]
    MIME --> Response
```

## Acceptance Criteria

- **partial** — The existing tests for each pass against the Python. — evidence:
  `tests/server-path-traversal.test.ts`: 15 passed, including the original 11;
  `tests/test_gen_sbom.py` and `tests/test_version_guard.py`: 43 passed.
  Reason: the server unittest migration remains in stage 6.
- **met** — A pull request with no version change is still refused. — evidence:
  `tests/version-guard-workflow.test.js::workflow command refuses an app-shell change without a bump`.
- **met** — The browser part of the SBOM is unchanged. — evidence:
  `tests/test_gen_sbom.py`, with the generator unchanged from PR #197's
  comparison against the original ordered inventory and checksums.

## Standards Review

Direct checks: standard-library Python, resolved-target containment, requested-name
MIME selection, generic HTTP errors, retained assertions, isolated canonicalised
fixtures and explicit staged files. No independent review claimed.

## Test Plan

- `tests/server-path-traversal.test.ts`: all original assertions retained. The
  wire case now starts the real Python process rather than a Deno wrapper.
  It failed before the Python owner existed and passes after the port.
- New cases cover malformed encoding, null bytes, outside symlinks, traversal after
  missing components, combined missing/parent/symlink escape, allowed normalisation,
  entry routes, cache headers, missing files, directories, read-error 500 and
  the in-root CSS symlink's status/content/text/css. The latter pins the working
  Develop behaviour rather than claiming a base regression.
- `tests/accessibility-workflow.test.js`: runs the real serve/scan shell block with
  a scanner stub that requests actual Python content and headers. Positive and
  rejecting cases cover block layout/comments, retired/commented commands, scan
  failure propagation, server cleanup and required path filters. The stub verifies
  wiring; it does not claim an actual pa11y browser audit.
- `tests/deno-quality-workflow.test.js`: positive and rejecting cases for bridge
  permissions and retirement of the old typecheck target. Existing checks remain.
- `tests/deno-lock-integrity.test.js` retires only the deleted server from its
  inputs and messages; assertions remain. `tests/renovate-quarantine.test.js`
  changes only a now-stale source comment; no Renovate settings change.
- Workflow corpus: accessibility.yml base's generic http.server lacks the required
  cache headers; head's command passes. deno-quality.yml rejects missing bridge
  flags and the retired target. No false positives/negatives in these two targets.
- Full `timeout 120 ./quality.sh < /dev/null` with CI unset: passed, 43 Python,
  356 JavaScript and 59 TypeScript tests. Version refusals, valid bumps and
  non-shell exemptions passed. Deno lint/fmt/check, actionlint, ShellCheck and
  diff checks passed.

## Merge verification

Hosted CI and independent review pending. Skipped: reviewer agents (explicit
no-delegation instruction), actual pa11y browser audit (wiring tested with a
scanner stub). Remaining scope: server unittest migration; no known local failure.
