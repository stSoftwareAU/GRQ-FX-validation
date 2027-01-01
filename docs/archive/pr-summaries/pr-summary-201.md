## Summary

Align the SBOM push trigger with `Develop`, the default branch, so its
pushes generate an SBOM artefact. Document manual dispatch and add branch
acceptance and rejection tests. Closes #201.

## Spec

### Intent and Rationale

- The previous `main` filter missed pushes to `Develop`; replace that filter
  using the existing workflow and test helpers.

### Essential Design Decisions

- Branch matching is case-sensitive: accept `Develop`; reject `main`,
  `develop`, `feature/sbom` and `milestone/sbom` pushes.
- Preserve pull-request, weekly scheduled and manual generation.

### Undiscoverable Facts

```text
Intent revalidation: review — reviewed Develop@10b88871279b — since 2026-12-31T20:59:25Z (issue opened) — 1 overlapping, 0 cited by an owner, 0 delivered by this issue
```

- Classification: actionable. Reviewed commit `10b88871279b` and PR #197:
  the Python migration retained the `main` push filter. GitHub confirms
  `Develop` is the default branch; this checkout has no `INTENT.md`.

## Evidence

- #201: Align the SBOM push trigger with Develop.
- #197: Port the SBOM generator, the local server and their tests to Python
  (3–6/6).
- The HTML change is a static SBOM test fixture; the dashboard UI is unchanged.
- Captured the dashboard over loopback using Playwright MCP
  `browser_navigate` and `browser_take_screenshot` at 1440 × 1000. CDN
  assets failed with `net::ERR_TUNNEL_CONNECTION_FAILED`, so this capture
  records limited rendering, not a fully styled visual check.

![Dashboard capture with CDN loading unavailable](docs/evidence/issue-201-dashboard.png)

- `tests/sbom-workflow.test.js` reads the real workflow using `loadWorkflow`
  and evaluates its branch filters with the existing `branchMatchesFilters`.

```mermaid
flowchart LR
    Push[Push to Develop] --> SBOM[Generate SBOM]
    PR[Pull request] --> SBOM
    Weekly[Weekly schedule] --> SBOM
    Manual[Manual dispatch] --> SBOM
    SBOM --> Upload[Upload sbom.cdx.json]
```

## Test Plan

- Added five `workflow push filter accepts/rejects` cases in
  `tests/sbom-workflow.test.js`: `Develop` accepted; `main`, `develop`,
  `feature/sbom` and `milestone/sbom` rejected.
- Added `workflow keeps pull requests into Develop and milestone branches`.
  Existing weekly schedule and manual dispatch assertions remain in
  `workflow runs on push, pull_request, a weekly schedule and manual dispatch`.
- The SBOM workflow fixture now copies `tests/fixtures/sbom/index.html`
  with the same script URL and integrity value previously written inline.
  The fixture is laid out as `deno fmt` requires, with `integrity` on a
  second line. The existing generation assertions still verify the resulting
  components, including the integrity hash.
- No existing tests or assertions were removed or weakened. The helper and
  its existing callers are unchanged; no duplicate branch-matching rule added.
- Before the workflow fix, the targeted suite failed on accepting `Develop`
  and rejecting `main` (17 passed, 2 failed) against the unchanged base workflow.
- `node --test tests/sbom-workflow.test.js < /dev/null`: passed, 19 tests.
- `actionlint .github/workflows/sbom.yml < /dev/null`: passed.
- `markdownlint-cli2 README.md docs/archive/pr-summaries/pr-summary-201.md
  < /dev/null`: passed.
- `deno fmt --check`, `deno lint` and `deno check tests/*.test.ts`: passed.
  `quality.sh` does not run these; the format check failed in CI on the
  one-line fixture.
- `timeout 1080 ./quality.sh < /dev/null`: passed, 74 Python, 365 Node and
  44 Deno tests; no skipped tests.
- Checked the README SBOM section, workflow comments and archived SBOM
  references for documentation drift; historical PR records remain historical.

## Merge verification

Hosted CI on this head and GitHub trigger execution are unverified. Browser
CDN loading was unavailable, so full visual rendering remains unchecked.
