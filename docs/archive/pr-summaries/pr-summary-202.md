## Summary

The weekly Deno dependency update, the only workflow here that pushes a branch
or opens a pull request, now does both with a one-hour GitHub App token for
this repository. The shared `ACTIONS_PUSH` token and the `GITHUB_TOKEN`
fallback are gone. If the App cannot issue a token, the run fails and no other
token is tried.

**Owner step:** an organisation administrator still has to set up the App, its
trust policy and the `DEPENDENCY_UPDATE_APP_CLIENT_ID` variable
(`SECURITY.md`, "Dependency-update credentials"). This repository sees no such
variable today. Until it exists, a weekly run that finds an update fails at the
mint step; a run that finds none passes.

Closes #202

## Spec

### Intent and Rationale

- A pull request opened with `GITHUB_TOKEN` does not start other workflows, so
  its checks would never run. That rules out the native token and leaves an App
  token.
- The workflow follows VibeCoder's federated App-token template for
  `deno-outdated.yml`. It trusts the workflow's own OIDC identity, so there is
  no stored key. Each run mints its own token, so nothing needs renewing.

### Essential Design Decisions

- The work is split in two. `outdated` runs the dependency tooling with read
  access and hands over a patch. `propose` mints the token, and runs no
  dependency tooling. Merging them would let dependency code reach the token.
- `propose` has `id-token: write`, which grants no write access to the
  repository. It runs only on the default branch, so a manual run from another
  branch no longer opens a pull request.
- When nothing is outdated, `propose` is skipped. An update pull request that is
  already open is then left as it is.
- The `deno outdated` command, schedule, concurrency and existing action pins
  are unchanged. The template's Ubuntu package step is left out, because this
  repository does not have that script.

### Undiscoverable Facts

- Intent revalidation: clear — reviewed Develop@9659a924aad2 — since
  2027-01-01T07:26:22Z (issue opened) — 0 overlapping, 0 cited by an owner, 0
  delivered by this issue. Classification: actionable.
- stSoftwareAU/VibeCoder#6566 and stSoftwareAU/VibeCoder#6567 are still open.
  This change follows the contract they describe and VibeCoder's existing
  template.
- VibeCoder's guide says a GitHub App holds at most 10 trust policies. If the
  family needs more, its alternative is a key in a `production` environment,
  which would change the mint step here.

## Evidence

CI and documentation only, so there is no screenshot.

```mermaid
flowchart LR
    cron[Monday 06:00 UTC] --> outdated[outdated: read only]
    outdated -- no change --> done[Pass]
    outdated -- patch --> mint{propose: mint App token}
    mint -- issued --> pr[Open pull request] --> checks[Normal checks start]
    mint -- refused --> fail[Run fails, no other token]
```

- Against the base workflow, the new checker reports that it reads
  `ACTIONS_PUSH` and opens a pull request without a minted App token, and that
  the job holds `contents` and `pull-requests` write. At the head it reports
  nothing for any of the 12 workflows.
- The pinned `create-github-app-token` code was run once by hand against a
  synthetic OIDC provider and GitHub API, with the inputs this workflow gives it:

  | Case | Exit | Token issued |
  | --- | --- | --- |
  | Issued | 0 | Yes; the request named this repository, contents and pull requests only |
  | One server error, then issued | 0 | Yes |
  | Client ID variable not set | 1 | No: "The 'client-id' … input must be set" |
  | Trust policy refuses | 1 | No: "HTTP 401 … trust policies" |
  | Server errors throughout | 1 | No, after four attempts |

- `actionlint` and Semgrep `p/default` report nothing on the changed workflow.
- The action SHAs were resolved with `gh api` in this run.
- #202: Migrate routine CI/CD writers to repository-scoped short-lived
  credentials.

Not checked: a live mint and pull request, which need the App.

## Acceptance Criteria

<!-- vibe-spec-review inputs="diff+issue-body" -->

- **met** — Automated tests/static workflow validation demonstrate preserved routine trigger and downstream check semantics — evidence: `tests/deno-outdated-workflow.test.js::the pull request is proposed automatically, and only from the default branch`, `tests/deno-outdated-workflow.test.js::the App's pull request starts the normal checks` — reviewer: met
- **met** — minimum job rights — evidence: `tests/workflow-credentials.test.js::write grants across all workflows are exactly the expected ones` — reviewer: met
- **met** — successful scoped credential handling — evidence: `tests/workflow-credentials.test.js::every workflow passes the credential checks`, and the hand run above — reviewer: met
- **met** — a visible failure without ambient fallback when credentials are unavailable — evidence: the fallback, `if:` and `continue-on-error` fixtures in `tests/workflow-credentials.test.js`, and the hand run above — reviewer: met
- **met** — The default-branch workflow definitions no longer depend on shared-credential paths for routine operation; obsolete legacy wiring is removed — evidence: `.github/workflows/deno-outdated.yml`, `tests/workflow-credentials.test.js` — reviewer: met
- **met** — Normal checks continue to run automatically — evidence: no other workflow changed; `quality.sh` runs the new tests — reviewer: met
- **met** — Add focused documentation if necessary — evidence: `SECURITY.md` — reviewer: met

## Standards Review

<!-- vibe-standards-review inputs="diff+CODING-STANDARDS.md" -->

- **violation** — a test that asserted only that the workflow list is not empty — evidence: `tests/workflow-credentials.test.js:351` — reason: fixed in this diff
- **clean** — dummy and "how" tests otherwise, edited expectations, refusal tests, gate over text, host state, portable shell, shallow history, docs owed by the change, dead code, DRY, Australian English, failing loud, secret exposure and scope

## Test Plan

- New `tests/workflow-credentials.test.js`:
  - every workflow is free of shared secrets, and its write grants are exactly
    the two expected ones;
  - fixtures that each break one rule give the exact finding: a shared secret
    read in several ways, a fallback or missing token, a missing or late mint, a
    wider token, a hidden mint failure, and syntax the parser cannot read;
  - four look-alikes give none.
- `tests/deno-outdated-workflow.test.js`, new tests:
  - neither job waits for an approval;
  - `propose` runs for a scheduled change and is skipped with no change or on
    another branch;
  - the shipped save and apply scripts run in temporary Git repositories, with
    and without an update;
  - the pull request starts the normal checks.
- `tests/deno-outdated-workflow.test.js`, changed expectations:
  - the test for the `ACTIONS_PUSH` to `GITHUB_TOKEN` fallback now requires the
    App token alone. The issue asks to "Replace shared-credential dependencies".
    Its branch, title and commit message assertions stay;
  - the test for `contents: write` and `pull-requests: write` now requires both
    jobs to be read-only. The issue asks for "minimum job rights". The App
    token's own rights are checked in the new file;
  - the pin test covers every action in both jobs, and the timeout test covers
    both jobs.
- The changed tests and the two checks on shipped workflows failed against the
  old workflow and pass now.
- `./quality.sh` passes: 74 Python, 411 Node.js and 44 Deno tests, no failures.
