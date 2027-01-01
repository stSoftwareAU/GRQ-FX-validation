## Summary

Replace the local TypeScript server with standard-library Python, update the
launcher and accessibility workflow, and migrate server assertions to Python
unittest. This merged PR includes both server implementation and test migration.
The SBOM generator and its tests are already on the base branch.

Part of #185

- [x] Port the server and launcher to Python.
- [x] Migrate server tests and retire the TypeScript server and bridge.
- [x] Preserve base SBOM URL fixes, tests and documentation during the merge.
- [ ] Verify the merged tree through the worker's checks and independent review.

## Design

`helpers/server.py::get_file_path` normalises the whole joined path before
resolving symlinks and checking containment. Reads use the resolved target;
`handle_request` chooses MIME from the requested asset name, preserving CSS
aliases to extensionless in-root targets. The server binds to loopback and
retains routes, cache headers and generic error bodies.

`helpers/server.sh` starts Python with exec. Accessibility uses the same server,
bounded curl retries and process cleanup, with server and launcher PR path
filters. The workflow runs before merge rather than on post-merge pushes.
README and CONTRIBUTING describe the Python server and test runner.

Deno tooling remains for the remaining TypeScript tests. The retired server
needs neither a typecheck target nor subprocess/fixture-write permissions.
The workflow validator retains the base's subprocess assertions and adds the
server retirement checks; its subprocess rule has one shared owner.

## Evidence and Test Plan

- `tests/test_server.py` exercises path confinement, raw HTTP requests, response
  bodies, cache headers, MIME types, the real CLI and Bash launcher. It retains
  the original server contracts, including the CSS symlink behaviour, and covers
  malformed paths, missing/parent/symlink escapes, invalid ports and bind errors.
  The earlier branch summary recorded 24 passing cases before this merge;
  that result is historical, not verification of the merged tree.
- `tests/accessibility-workflow.test.js` exercises the actual serve-and-scan
  shell block with a scanner stub, including failure propagation, cleanup,
  comments/layout and required path filters. It does not run pa11y itself.
- `tests/deno-quality-workflow.test.js` retains all base tests and assertions,
  including rejection of scoped and broad subprocess grants, alongside the
  server fixture-write and retired typecheck-target checks. No base test was
  weakened, deleted or skipped.
- `tests/deno-lock-integrity.test.js` removes the retired server from its import
  inventory while retaining integrity assertions for the remaining Deno tests.
- `tests/version-guard-workflow.test.js` retains the unchanged-version refusal,
  valid bump and non-shell exemptions. Version 1.0.117 remains consistent across
  the dashboard, asset queries, service-worker registration and cache names so
  the server stack's release stamps do not roll back to the base's 1.0.115.
- Base integration retains all `tests/test_gen_sbom.py` assertions and the
  scoped-module and CDN asset-path fixes in `scripts/gen-sbom.py`. Their
  reproduction against pre-fix Python revision `28a9914` and 24 passing SBOM
  tests were recorded by the base summary; no new SBOM fix is claimed here.
  Browser inventory/checksum assertions remain in that suite.

## Remaining work and risks

The summary and PR description were refreshed against the staged diff from the
base. Skipped this merge run: test suites, quality gate, browser/pa11y checks and
independent review; merged-tree checks and the merge commit/push belong to the
worker. Earlier reported results do not establish a passing merged revision.
No known unresolved conflict remains.
