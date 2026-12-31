## Summary

Ported the local server to standard-library Python, switched `server.sh` and
the accessibility workflow, and retained the TypeScript assertions through a
test-only bridge. Stage 5 of six, based on #194.

Part of #185

## Spec

### Intent and Rationale

- Keep server logic and its original assertion-runner migration separate, as
  #184 (Move GRQ-FX-validation off Deno) requires.

### Essential Design Decisions

- `resolve_request` normalises the complete path before resolving symlinks and
  checking containment; `read_response` reads that target and uses the normalised
  requested filename for MIME. This preserves in-root symlink MIME behaviour.
- The Python CLI binds to 127.0.0.1 and reports its actual port; `server.sh`
  execs it so process termination reaches the server. Python accepts ports 0–65535.
- Accessibility uses this same confined server; curl provides bounded readiness
  retries. The redundant post-merge scan is removed under the workflow standard;
  PR checks cover helper changes and retain Develop/milestone targets.

### Undiscoverable Facts

- Intent revalidation: unverified — reviewed Develop@6b1dcc8f66a7 — since
  2026-12-27T02:35:42Z (issue opened). Executor REST checks resolved the eight
  script/workflow paths: no later commits; `INTENT.md` returned 404.
  Classification: actionable. The worker check was unverified.
- Read #185: Move the version check, SBOM and local server to Python. Reproduced
  #189's MIME finding against its reviewed head: an in-root CSS symlink returned
  application/octet-stream. Current base TypeScript returns 200 text/css with
  the same bytes. The new regression passes against this Python port.
- Independent agents were not dispatched under the no-delegation instruction.

## Evidence

Server/tooling changes; HTML edits contain release stamps only.

```mermaid
flowchart LR
    Local[server.sh] --> CLI[Python loopback server]
    A11y[Accessibility job] --> CLI
    CLI --> Resolve[Normalise then resolve symlinks and confine]
    Resolve --> Response[Read target and select requested MIME]
    TS[Existing TS assertions] --> Bridge[Test-only bridge] --> Resolve
```

## Acceptance Criteria

- **partial** — The existing tests for each pass against the Python. — evidence:
  `tests/server-path-traversal.test.ts`: all 11 pass against Python — reason:
  the server unittest migration and bridge removal remain in stage 6.
- **met** — A pull request with no version change is still refused. — evidence:
  `tests/version-guard-workflow.test.js::workflow command refuses an app-shell change without a bump`.
- **met** — The browser part of the SBOM is unchanged. — evidence:
  `tests/test_sbom.py` and `tests/test_sbom_cli.py`; this stage changes no SBOM logic.

## Standards Review

- Direct checks: loopback binding, standard-library HTTP, normalisation before
  symlinks, resolved-target reads, requested MIME, generic errors, process cleanup,
  retired TypeScript owner removed and staged-path allowlist. No independent review claimed.

## Test Plan

- Original server suite: 11 passed on base TypeScript and 11 passed through
  Python. Kept its assertions; the wire case now starts the real Python CLI.
- `tests/test_server_http.py`: 14 passed through both the CLI and real shell
  launcher. Covers URL aliases, MIME mappings, cache headers, HEAD, static method
  responses, 404 bodies/types, malformed encodings, traversal, outside symlinks,
  missing/../symlink confinement and the in-root symlink MIME regression.
  Fixtures contain actual outside sentinel files and accepting controls.
- The six initial HTTP cases failed before the Python server existed. The MIME
  case separately failed on #189's head with the exact wrong Content-Type and
  passes after this port. No base vulnerability or new exploit is claimed.
- `tests/test_server_responses.py`: 2 passed, covering generic 500 without private
  diagnostics (injected read failure, real-file accepting control) and invalid ports.
- Workflow/integrity targeted checks: 30 passed. Updated only obsolete server
  scan/typecheck paths; remaining Deno integrity checks and inventory stay.
  Accessibility validator checks Python invocation with negative and wrapped cases.
  Its old push assertion now checks absence, as the workflow standard requires.
- Full `timeout 1020 env -u CI ./quality.sh < /dev/null`: passed, 61 Python,
  349 Node and 55 Deno tests. Deno lint/fmt/type checks, actionlint, ShellCheck
  and diff checks passed. No dependency lock changed.

## Merge verification

Hosted CI and independent review pending. Skipped: reviewer agents (no
 delegation requested), live pa11y scan. Remaining scope: stage 6; no known local
 test failures. HTTP tests ran inside the container; macOS was not executed.
