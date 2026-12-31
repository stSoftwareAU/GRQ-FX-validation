## Summary

Move the server assertions to Python unittest, test the real launcher and remove
the temporary TypeScript adapter. Stage 6 of six, stacked on PR #199. The complete
sequence is PR #197 (SBOM logic), #198 (SBOM tests), #199 (server logic), then this
PR (server tests); merge in that order before closing the parent issue.

Part of #185

## Spec

### Intent and Rationale

- Finish #184's logic-first, tests-second sequence while preserving the version
  guard already delivered by #191/#192. This PR changes the runner, not server logic.

### Essential Design Decisions

- `tests/test_server.py` calls the real Python owner, starts its actual CLI and
  runs the real Bash launcher from another directory. Assertions include raw HTTP
  paths, so a client's URL normalisation cannot hide traversal test inputs.
- `test_css_symlink_content_type_and_routes` asserts 200, exact bytes and text/css
  for an allowed CSS symlink to an extensionless in-root target, preserving the
  working Develop contract identified in the PR #189 review.
- Retire the TypeScript server suite/adapter and their Deno subprocess/write
  permissions. Repository-wide Deno tooling and remaining test dependencies stay.

### Undiscoverable Facts

- Intent revalidation: unverified — reviewed Develop@902f55cba64c — since
  2026-12-27T02:35:42Z (issue opened). Classification: partially superseded.
  REST checks resolved all eight paths and INTENT.md: only 60c132a (#191
  including #192) touched them; INTENT.md returned 404. Version guard/unittest
  and ci.yml scope are met by that commit. This stack supplies the remainder.
- #184: Move GRQ-FX-validation off Deno. #185: Move the version check, SBOM and
  local server to Python. The earlier combined PR #189 remains closed; none of
  its abandoned code was restored. No reviewer agents: explicit no-delegation instruction.

## Evidence

CLI/test tooling only; HTML changes only release stamps. Server logic and SBOM
logic remain unchanged from their separately tested port PRs. The original SBOM
component comparison and original handler CSS-symlink comparison are recorded
in PRs #197 and #199 respectively.

```mermaid
flowchart LR
    Quality[quality.sh] --> Unit[Python unittest]
    Unit --> Pure[Server path and response contracts]
    Unit --> Process[Actual Python server]
    Unit --> Launcher[Real server.sh]
    Launcher --> Process
    Process --> HTTP[Raw HTTP response assertions]
```

## Acceptance Criteria

- **partial** — The existing tests for each pass against the Python. — evidence:
  `tests/test_server.py`: 24 passed; `tests/test_gen_sbom.py`: 21 passed;
  `tests/test_version_guard.py`: 22 passed. All ports and test migrations are
  implemented in the four-PR stack. reason: CI not yet verified — remaining:
  merge-verification-only. Earlier stack PRs also await merge; keep #185 open
  until the complete sequence lands.
- **met** — A pull request with no version change is still refused. — evidence:
  `tests/version-guard-workflow.test.js::workflow command refuses an app-shell change without a bump`.
- **met** — The browser part of the SBOM is unchanged. — evidence:
  `tests/test_gen_sbom.py` retains checksums, component identities and ordering;
  generator unchanged from PR #197's original-output parity check.

## Standards Review

Direct checks: all 15 transferred server cases remain protected; standard-library
unittest, real production entry points, raw HTTP requests, isolated canonicalised
temporary roots, bounded process cleanup and explicit staging. No independent review claimed.

## Test Plan

- `tests/test_server.py`: 24 passed. The original 11 server cases and the four
  additions from PR #199 are retained in direct or wire tests. Stronger exact-body
  assertions retain the original no-source/no-passwd leak checks. Coverage also
  includes the real launcher, HEAD/other methods, MIME table, valid encoded assets,
  non-path/backslash refusals, specific port errors and real bind-failure causes.
  The initial 22-case migration passed before removing the bridge. The final
  24 cases pass against that unchanged stage-5 owner; these pin existing contracts
  rather than introduce new server logic.
- Removed `tests/server-path-traversal.test.ts` and `tests/server-adapter.ts`
  after migration. No supported behaviour assertion dropped.
- `tests/deno-quality-workflow.test.js`: accepts the retired bridge and rejects
  obsolete subprocess/write grants and the retired server typecheck target.
  Existing workflow checks remain. These tests read the parsed workflow and
  exercise both accepted head wiring and deliberately invalid fixtures.
- Full `timeout 120 ./quality.sh < /dev/null` with CI unset: passed, 67 Python,
  356 JavaScript and 44 TypeScript tests. Existing unchanged-version, valid-bump
  and non-shell-exemption regressions passed. Deno lint/fmt, actionlint and diff
  checks passed. No server implementation or dependency settings change here.

## Merge verification

Published checks on this head passed: Deno quality/audit, SBOM, actionlint,
Semgrep, dependency review, Gitleaks, Markdown lint and ShellCheck. CI/CD and
accessibility target Develop/milestone branches, so those hosted jobs remain
pending for the stacked PR until retargeting; local full quality passed.
Independent review pending. Skipped: reviewer agents (explicit
no-delegation instruction), actual pa11y browser audit (workflow wiring is covered
by its scanner stub). Remaining implementation scope: none; the stack awaits
review and ordered merges. No known local failure.
