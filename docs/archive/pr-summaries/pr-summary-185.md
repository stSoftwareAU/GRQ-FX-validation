## Summary

Port the SBOM generator and tests to standard-library Python and run it from
sbom.yml. Stages 3–4 of six; the server port remains.

Part of #185

- [x] Replace the TypeScript generator with `scripts/gen-sbom.py`.
- [x] Move its tests to `tests/test_gen_sbom.py` and remove the temporary adapter.
- [x] Restore scoped module identities and CDN asset paths containing `@`.

## Design

`build_sbom` owns assembly and ordering; `deno_module_identity` and
`cdn_url_identity` own URL identities. Existing lock, HTML/SRI and bare-URL
callers use these owners. Version extraction reuses
`helpers/version_check.py::extract_version_refs`. Required input reads, JSON
parsing and output writes fail the command on error. The SBOM workflow uses
Python without installing Deno; remaining Deno tests keep their tooling with
the obsolete subprocess permission removed.

## Evidence

- #185: Move the version check, SBOM and local server to Python.
- Both URL defects reproduced against pre-fix PR head `28a9914`: identity
  assertions reported `None` instead of the expected name/version, and
  assembly returned `[]` instead of three components. This red run was against
  the PR's Python implementation, not Develop's TypeScript implementation.
- Read Develop's `scripts/gen-sbom.ts::denoModuleIdentity` and `cdnUrlIdentity`:
  their patterns select the version after the package, preserving a leading
  scope marker. The Python correction uses string searches without new regexes.
- Documentation reviewed: README's **Software Bill of Materials (SBOM)**
  section and the generator module comment. README now describes scoped URLs
  and jsDelivr/unpkg asset paths containing `@`.

## Acceptance Criteria

- **partial** — The existing tests for each pass against the Python. — evidence:
  `tests/test_gen_sbom.py` and `tests/test_version_guard.py` pass through
  `./quality.sh`. Reason: server logic and unittest ports remain in stages 5–6.
- **met** — A pull request with no version change is still refused. — evidence:
  `tests/version-guard-workflow.test.js::workflow command refuses an app-shell change without a bump`.
- **met** — The browser part of the SBOM is unchanged. — evidence:
  `tests/test_gen_sbom.py::test_tag_integrity`, `test_merge_prefers_hashes`,
  `test_deterministic_ordering`, `test_actual_cli_output` and
  `test_document_keeps_scoped_modules_and_at_asset_paths` check identities,
  versions, ordering and checksums.

## Test Plan

- `timeout 30 python3 -B -m unittest discover -s tests -p test_gen_sbom.py < /dev/null`:
  24 tests passed after the fix. Before it, the three new methods produced
  11 failures/subtest failures. Existing tests and assertions were retained.
- Branch outcomes: `tests/test_gen_sbom.py::test_cdn_identity_with_at_in_asset_path`
  covers jsDelivr and unpkg, scoped and unscoped packages, later `@` signs,
  missing versions and empty versions. `test_scoped_deno_identity` covers HTTP
  and HTTPS, no asset suffix, regular and `@` asset suffixes, missing and empty
  versions. Existing unscoped and non-CDN cases remain.
- `tests/test_gen_sbom.py::test_document_keeps_scoped_modules_and_at_asset_paths`
  drives production assembly through lock parsing, HTML/SRI and bare-URL
  parsing, asserting the exact three component objects.
- Prior test migrations: `tests/gen-sbom.test.ts` and `tests/sbom-adapter.ts`
  were removed after transferring contracts to Python unittest.
  `tests/sbom-workflow.test.js` replaces obsolete Deno setup/command assertions
  with real workflow execution, exact inventory/checksums and failure checks.
  `tests/deno-quality-workflow.test.js` rejects obsolete or broad subprocess grants.
- `timeout 1020 ./quality.sh < /dev/null`: passed, including Python unittest,
  JavaScript workflow tests and the local Deno suite.
- `git diff --check`: passed.

## Remaining work and risks

Server logic and test ports remain under #185. Hosted CI and independent
verification of these local fixes are pending. Skipped: browser checks,
because this change affects generator tooling rather than a visual surface;
pushing is assigned to the worker. No known local failure remains.
