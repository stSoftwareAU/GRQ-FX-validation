## Summary

Removed the unused worker-module detection, Deno setup and Mermaid validation
steps from the Markdown workflow. Markdown lint and its existing pins remain;
workflow comments and README now describe the job it runs. Incremented the app
version consistently as required by the parent issue.

Closes #186.

## Spec

### Intent and Rationale

- The referenced worker module is absent; removing its unused steps leaves the
  Markdown check running directly through `markdownlint-cli2`.

### Essential Design Decisions

- Retained the existing Node runtime and pinned Markdown linter: this issue
  removes unused Deno steps rather than replacing the Markdown lint engine.
- The executor instruction prohibits delegation, so no reviewer sub-agents were
  dispatched. The acceptance assessment below is local validation, not an
  independent reviewer verdict.

### Undiscoverable Facts

- Intent revalidation: unverified — reviewed Develop@6d871c992348 — since 2026-12-27T02:35:44Z (issue opened) — NOT verified: `markdown-lint.yml` is named without a directory and is not a file at the root of Develop, so it was not checked; `worker/deno/mod.ts` is not a file at that path on Develop and no commit since the issue was opened touched it, so it was not checked
- Classification: **actionable**. GitHub commits API queries since issue creation
  returned no changes for `.github/workflows/markdown-lint.yml`, `INTENT.md` or
  `worker/deno/mod.ts`; the latter two files are absent in this checkout.

## Evidence

- #186: Remove the unused Deno steps from the Markdown check.
- #184: Move GRQ-FX-validation off Deno; requires a version increment per PR.
- Using the repository configuration in isolated temporary directories,
  `npm exec --yes --package=markdownlint-cli2@0.23.3 -- markdownlint-cli2`
  accepted `# Valid Markdown` with a paragraph (exit 0), and rejected
  `#Missing space` (exit 1), reporting `MD018/no-missing-space-atx`.
- CI configuration change; HTML changes are version stamps only, so no visual
  screenshot was required. No new dependencies or external-input paths added.

```mermaid
flowchart LR
    PR[Pull request] --> Checkout[Checkout]
    Checkout --> Node[Set up and verify Node]
    Node --> Install[Install pinned markdownlint-cli2]
    Install --> Lint[Lint Markdown]
```

## Acceptance Criteria

- **met** — The Markdown check still runs, and still refuses a badly formed file.
  Evidence: `.github/workflows/markdown-lint.yml`,
  `tests/markdown-lint-workflow.test.js`, and the real pinned-linter fixture
  results above. This is the executor assessment; delegated review was prohibited.

## Standards Review

- Local checks found the retained action pins, checkout credential setting,
  runtime assertion, concurrency, timeout and branch filters intact. No
  independent standards review was dispatched, per the executor instruction.

## Test Plan

- `tests/markdown-lint-workflow.test.js`: the new workflow assertion failed
  against the original workflow with “Markdown lint must not detect or run the
  absent worker module”, then passed after removal. Added allowed lint-only
  controls and specific refusals for missing/conditional lint and each retired
  worker step, including YAML block scalars and comments before an action.
- Removed the obsolete requirement for `denoland/setup-deno`, as explicitly
  requested by #186. Checkout and Node SHA assertions, exact package versions,
  configuration, permissions and milestone coverage remain protected.
- The workflow validator polices only `markdown-lint.yml`: base rejected (true
  positive), head accepted; zero observed false positives or false negatives.
  Markdown archives are historical records, not workflow inputs. No twinned
  removal rule was found; archived descriptions of old deliveries were retained.
- Targeted command: `node --test tests/markdown-lint-workflow.test.js tests/action-pin-version-comments.test.js tests/deno-version-pin.test.js tests/node-version-pin.test.js tests/workflow-concurrency.test.js tests/workflow-timeout-minutes.test.js` — 52 passed.
- `deno fmt --no-config tests/markdown-lint-workflow.test.js` — passed.
- `actionlint .github/workflows/markdown-lint.yml` — passed.
- `./quality.sh < /dev/null` — passed: 339 Node tests and 95 Deno tests.
- Pinned `markdownlint-cli2@0.23.3` repository scan — passed: 90 Markdown
  files, zero issues, including this summary.
- Documentation sweep covered the README Quality Gate section, contributing
  style guidance, workflow/test comments and historical summary references.

## Merge verification

Hosted PR checks and independent review remain pending. This executor was not
assigned a push, so it leaves committed changes locally for the worker.

Skipped or not checked: hosted CI and independent review; no other known gaps.
