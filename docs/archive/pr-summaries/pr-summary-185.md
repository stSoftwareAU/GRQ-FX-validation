## Summary

Moved the remaining server assertions to unittest and removed the final
TypeScript bridge. The real HTTP checks cover the Python CLI and shell launcher.
Stage 6 of six, based on #195. All six stages are committed separately and must
land in order: #191 → #192 → #193 → #194 → #195 → this PR.

Part of #185

## Spec

### Intent and Rationale

- Finish the server test-runner port separately from its logic port, as #184
  (Move GRQ-FX-validation off Deno) requires.

### Essential Design Decisions

- The production server is unchanged in this stage. `tests/test_server.py`
  calls its path/response owners directly; the inherited HTTP suite exercises
  both entry points with isolated files and bounded process cleanup.
- Removed the obsolete bridge-only subprocess permission. Deno inventory stays
  because other TypeScript suites still import Deno dependencies.
- Keep #185 open until the six-stage stack reaches Develop. No merge, issue
  closure or PR lifecycle transition is performed by this executor.

### Undiscoverable Facts

- Intent revalidation: unverified — reviewed Develop@6b1dcc8f66a7 — since
  2026-12-27T02:35:42Z (issue opened). The worker had not resolved the paths.
  Executor REST queries resolved all eight script/workflow paths and found no
  later commits; `INTENT.md` returned 404. Classification: actionable. Develop
  remained at 6b1dcc8f66a735b6d09177c123a5e47204403353 at the final check.
- Read #185: Move the version check, SBOM and local server to Python. Rechecked
  #189 feedback: the symlink MIME regression was reproduced and corrected in
  #195; the reported dummy-test files are not introduced by this stack.
- Independent reviewer agents were not dispatched because this executor was
  explicitly instructed not to delegate. No reviewer provenance is claimed.

## Evidence

Test tooling changes; HTML edits contain release stamps only.

```mermaid
flowchart LR
    Gate[Local and CI quality.sh] --> Unit[Python unittest]
    Unit --> Direct[Path and response contracts]
    Unit --> HTTP[Real CLI and launcher HTTP checks]
    Direct --> Server[Unchanged Python server]
    HTTP --> Server
```

- Server migration complete: the retired TypeScript owners and temporary
  test bridges are absent at this head. This stage removes the last
  bridge; prior stages removed the other ports' bridges.
- Version guard CLI against this PR's base: passed with a consistent bump.
- #195's hosted checks were observed successful: Quality Gate, Deno quality,
  version guard, SBOM, accessibility, actionlint, ShellCheck, Markdown lint,
  Semgrep, Gitleaks and dependency review. Deployment was skipped for the PR.

## Acceptance Criteria

- **met** — The existing tests for each pass against the Python. — evidence:
  `tests/test_version_guard.py` (22), `tests/test_sbom.py` (20) and the migrated
  server assertions in `tests/test_server.py` (10) plus
  `tests/test_server_http.py::test_loopback_refuses_encoded_parent_over_wire`.
- **met** — A pull request with no version change is still refused. — evidence:
  `tests/version-guard-workflow.test.js::workflow command refuses an app-shell change without a bump`.
- **met** — The browser part of the SBOM is unchanged. — evidence: #193's exact
  TypeScript/Python component comparison with identical inputs;
  `tests/test_sbom.py` and `tests/test_sbom_cli.py` continue to pass. This stage
  changes no generator logic.

## Standards Review

- Direct checks: retained assertions and accepting controls, isolated canonical
  fixture paths, no production test-only API, standard-library unittest, process
  termination, obsolete permission removal and explicit staged paths. Independent
  Spec and Standards reviews remain unperformed under the no-delegation instruction.

## Test Plan

- Moved the original 10 path/response cases to `tests/test_server.py`, retaining
  their expected paths, refusal results and no-leak assertions. The original
  wire case now lives in `tests/test_server_http.py` and runs through both the
  CLI and launcher. No behaviour assertion was dropped.
- Removed `tests/server-path-traversal.test.ts`, `tests/server-adapter.ts` and
  `tests/python-adapter.ts` after transferring their assertions. The bridge-only
  Deno permission validator is obsolete; other workflow checks remain.
- Canonicalised temporary fixture roots on both sides of path comparisons for
  platforms where the system temporary directory itself resolves through a symlink.
- Targeted server tests: 28 passed against the preceding Python implementation
  before removing TypeScript. These protect existing behaviour, so a new red
  production regression is not claimed for this test-runner migration.
- Targeted workflow/quality-dispatch tests: 29 passed. Deno lint/fmt, actionlint,
  ShellCheck and diff checks passed.
- Full `timeout 1020 env -u CI ./quality.sh < /dev/null`: passed, 73 Python,
  348 Node and 44 Deno tests. The test commands used stdin from `/dev/null`.

## Merge verification

All six stages passed their local quality gates. This PR's hosted checks and
independent review remain pending; the preceding #195 checks passed. Merge the
stack in order before treating #185 as delivered on Develop.

Skipped: independent reviewer agents (no delegation requested), local pa11y and
macOS execution. Hosted pa11y passed for #195. Remaining risk: the stack is not
yet merged; no known local check failure remains.
