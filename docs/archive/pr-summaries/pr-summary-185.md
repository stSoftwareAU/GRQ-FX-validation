## Summary

Ported the PWA version guard, SBOM generator and local server to Python's
standard library. CI and the local launcher invoke Python; the existing
TypeScript assertions call the Python implementations through temporary
test-only adapters. Removed the retired TypeScript implementations, updated
active documentation and raised the PWA version references to `1.0.112`.

Part of #185

Delivery status:

- [x] Version-guard logic port, retaining TypeScript assertions.
- [ ] Version-guard unittest port and adapter removal.
- [x] SBOM logic port, retaining TypeScript assertions.
- [ ] SBOM unittest port and adapter removal.
- [x] Local-server logic port, retaining TypeScript assertions.
- [ ] Local-server unittest port and adapter removal.

The completion request explicitly asked this pass to finish the remaining
issue-level test criterion. This combines the remaining logic ports on this
branch, departing from #185's original separate-PR delivery instruction.
The test-runner ports remain separate work under #184; every original logic
test now exercises Python without waiting for those ports.

## Spec

### Intent and Rationale

- Replace the small version-guard, SBOM and server scripts without adding dependencies or
  changing the test runner in the same PR.

### Essential Design Decisions

- `helpers/version_check.py` owns extraction, consistency and bump decisions;
  `scripts/check-version-bump.py` and `tests/version-check-adapter.ts` call it.
- `scripts/gen_sbom.py` owns the CycloneDX inventory; `scripts/gen-sbom.py`
  provides the CLI. Retain the Deno inventory while the tests still use Deno.
- `helpers/server.py` owns path resolution and responses and binds to
  `127.0.0.1`; the server tests start the actual Python HTTP server.
- Preserve the non-shell exemption, consistency checks and existing explicit
  skip when a readable diff has no base version. Unavailable diffs fail.
- Reject empty and option-like base refs before Git can reinterpret them.
- Python 3.10 or newer is required. Temporary test adapters contain transport
  and types; the Python implementations own the production decisions.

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

Script and CLI changes; the HTML diff contains version stamps only.

```mermaid
flowchart LR
    CI[CI and local launcher] --> CLI[Python entry points]
    CLI --> Owners[Version guard, SBOM and server]
    TS[Existing TypeScript assertions] --> Adapters[Test-only adapters]
    Adapters --> Owners
    Owners --> Results[Version decisions, inventory and HTTP responses]
```

- Compared the base TypeScript owner with Python on both base and head shell
  contents: 13 references in each set, identical extraction and consistency
  results, zero false positives or false negatives on those inputs.
- Compared the base TypeScript SBOM generator on base HTML/service-worker
  inputs with the new Python generator on head inputs: all four inventory
  components match exactly, including the three browser components and their
  SHA-384 digests. The Deno std component remains present.

## Acceptance Criteria

<!-- vibe-spec-review inputs="diff+issue-body" -->

The independent Spec reviewer judged the completed implementation and test
evidence in the diff. The reviewer did not execute tests; the execution results
below were observed by the executor and parent agent.

- **met** — The existing tests for each pass against the Python. — evidence:
  `tests/version-bump-guard.test.ts`, `tests/gen-sbom.test.ts` and
  `tests/server-path-traversal.test.ts` retain their logic assertions through
  Python adapters; the wire test starts the actual Python server — reviewer: met
- **met** — A pull request with no version change is still refused. — evidence:
  `tests/version-guard-workflow.test.js::workflow command refuses an app-shell
  change without a bump`; the non-shell exemption has an accepting control
  — reviewer: met
- **met** — The browser part of the SBOM is unchanged. — evidence: the component
  comparison above, `tests/gen-sbom.test.ts` and
  `tests/python-script-ports.test.js::Python SBOM workflow command inventories pinned browser and Deno dependencies`
  — reviewer: met
- **unrequested** — The version CLI rejects empty/option-like base refs, adds
  a 30-second Git timeout and fails on working-tree read errors other than
  missing files — evidence: `scripts/check-version-bump.py` and
  `tests/version-guard-workflow.test.js` — reviewer: unrequested — reason:
  retained defensive hardening from the earlier version-guard port, beyond a
  direct language translation; invalid refs have integration coverage.
- **unrequested** — Full-string semver matching rejects a trailing newline
  accepted by the former JavaScript expression — evidence:
  `helpers/version_check.py::is_valid_semver` — reviewer: unrequested — reason:
  retained the earlier port's stricter interpretation of a bare version.
- **unrequested** — Server containment resolves symlinks and CLI port parsing
  requires an integer instead of the old `parseInt(...) || DEFAULT_PORT`
  behaviour — evidence: `helpers/server.py::get_file_path` and
  `helpers/server.py::main` — reviewer: unrequested — reason: filesystem-aware
  containment and standard-library argument parsing change edge-case behaviour
  beyond a direct port; normal server use and retained regressions pass.

## Standards Review

<!-- vibe-standards-review inputs="diff+CODING-STANDARDS.md" -->

- **clean** — Independent Standards reviewer checked the production Python
  owners, retired TypeScript removal, standard-library imports, argument-list
  Git calls, quoted CI base SHA, Python-only Deno subprocess permission,
  loopback binding and path containment, adapter calls, fixture cleanup,
  consistent `1.0.112` stamps and active runtime documentation.
- **clean** — No standards violations asserted by the reviewer — reason:
  `CODING-STANDARDS.md` is absent at the repository root, so repository
  standards conformance could not be assessed; no substitute was consulted.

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
- `tests/gen-sbom.test.ts` and `tests/server-path-traversal.test.ts`: all 30
  original tests passed on TypeScript. Redirecting them to the adapters before
  Python existed produced 20 missing-module failures (19 SBOM cases and the
  server module startup). After implementation, 31 passed, including the new
  successful asset/MIME/cache/HEAD case. The original wire test now starts
  Python and checks its actual loopback bind address.
- Preserved every original SBOM/server logic assertion except the generator
  tool-name expectation, changed from `gen-sbom.ts` to `gen-sbom.py` for truthful
  provenance. Replaced the SBOM workflow's Deno-setup assertions with a
  no-Deno-setup check because that job now runs only standard-library Python;
  kept pin checks for the remaining actions.
- Workflow updates were red-checked: three failures before the Python command
  changes, then all 23 SBOM/accessibility workflow tests passed. The new
  `tests/python-script-ports.test.js` runs the actual SBOM workflow command
  and checks its generated browser hashes and retained Deno inventory.
- `deno lint`, `deno fmt --check` and `deno check --frozen tests/*.test.ts`
  passed. Removed the deleted server from the workflow's type-check target;
  the test glob imports all temporary adapters.
- `timeout 180 env -u CI ./quality.sh < /dev/null`: passed, with 349 Node tests
  and 97 Deno tests. All test invocations used stdin from `/dev/null`.
- Actionlint on the four changed workflows, ShellCheck on `helpers/server.sh`
  and `quality.sh`, Python AST parsing, Markdown lint and `git diff --check`
  passed.
- `python3 -B scripts/check-version-bump.py origin/Develop`: passed with the
  committed app-shell bump. Active documentation and callers use the Python
  paths; remaining references to retired paths are historical PR records.

## Deno regression avoided

Kept the existing TypeScript logic assertions under Deno; added no Node tooling
or dependencies. The Python implementations use only the standard library.
The Deno SBOM inventory remains until Deno packages leave the repository.

## Merge verification

Required GitHub CI and code review are pending; neither is claimed as passed.

Independent Spec and Standards reviewers were dispatched separately over the
completed implementation diff. Remaining work: the three test-runner ports
above. Remaining risk: temporary adapters require Python wherever the Deno
tests run. Repository standards conformance remains unassessed because the
standards document is absent. The original separate-PR delivery instruction
is not fulfilled by combining the remaining logic ports in this completion pass.
