## Summary

Removed the unused worker-module detection, Deno setup and Mermaid validation
steps from the Markdown workflow. Markdown lint and its existing pins remain;
workflow comments and README now describe the job it runs. Incremented the app
version consistently as attributed to the parent issue. The branch also converts
interpolated dashboard console messages to fixed format strings.

Closes #186.

## Spec

### Intent and Rationale

- The referenced worker module is absent; removing its unused steps leaves the
  Markdown check running directly through `markdownlint-cli2`.

### Essential Design Decisions

- Retained the existing Node runtime and pinned Markdown linter: this issue
  removes unused Deno steps rather than replacing the Markdown lint engine.
- Independent Spec and Standards reviewers assessed the branch diff separately.
  Their verdicts and input limitations are recorded below.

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

<!-- vibe-spec-review inputs="diff+issue-body" -->

- **met** — Remove the three unused steps — evidence:
  `.github/workflows/markdown-lint.yml` deletes worker detection, Deno setup and
  Mermaid validation; related comments, README wording and the obsolete Deno
  action assertion are updated — reviewer: met
- **partial** — The Markdown check still runs, and still refuses a badly formed
  file — evidence: `.github/workflows/markdown-lint.yml` retains pinned install
  and unconditional lint execution; `tests/markdown-lint-workflow.test.js`
  checks their presence and rejects conditional steps — reviewer: partial —
  reason: the diff has no executable malformed-Markdown fixture test; the
  reported `MD018` rejection above was not independently verified by the reviewer.
- **partial** — Failure detection: Markdown check goes red on the PR — evidence:
  `.github/workflows/markdown-lint.yml` retains the lint command without added
  failure suppression — reviewer: partial — reason: the diff does not establish
  a hosted PR failure run; hosted checks remain pending.
- **met** — Supporting documentation and regression coverage — evidence:
  `README.md`, `tests/markdown-lint-workflow.test.js` and this summary describe
  the retained job, reject retired steps and cover YAML block scalars and
  comments — reviewer: met
- **unrequested** — Dashboard logging changes — evidence: `docs/index.js:729`
  through the console change at line 1600 replaces interpolated messages with
  fixed format strings and separate arguments — reviewer: unrequested — reason:
  existing branch commit `e3432eb` hardens console format strings; issue #186
  requests workflow removal and supplies no dashboard logging requirement.
- **unrequested** — Application version and cache changes — evidence:
  `docs/index.html`, `docs/index.js:2`, `docs/sw-register.js:18` and `docs/sw.js:2`
  advance identifiers to `1.0.111` — reviewer: unrequested — reason: the existing
  summary attributes this to #184, whose rules were outside the review inputs;
  the supplied issue body alone does not verify that requirement.

The independent Spec reviewer read only the issue body and branch diff. No tests
were run by that reviewer; parent #184 rules and narrative validation claims
were not independently verified. The partial and unrequested verdicts are
retained without an executor override.

## Standards Review

<!-- vibe-standards-review inputs="diff+CODING-STANDARDS.md" -->

- **clean** — Reviewed the supplied diff's workflow removal, test changes, README
  and archived summary, version updates, and logging changes. No standards
  violation can be substantiated from the permitted inputs.
- **clean** — Visible version changes consistently use `1.0.111`; the README's
  description matches the shown removal of Deno workflow steps.

Limitation: `CODING-STANDARDS.md` is absent from the checkout. Repository
coding-standard compliance therefore remains unverified; no substitute rules or
documents were used. The independent Standards reviewer inspected the diff and
confirmed the standards file's absence; no files were edited or tests run by
that reviewer. The marker identifies the requested inputs, not a claim that the
missing file was read.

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

Independent Spec and Standards reviews are recorded above; hosted PR checks
remain pending. This executor was not assigned a push, so it leaves committed
changes locally for the worker.

Skipped or not checked: hosted CI, independent execution of the reported malformed
fixture, parent #184 rules in the Spec review, and coding-standard compliance
because `CODING-STANDARDS.md` is absent. See the review verdicts above.
