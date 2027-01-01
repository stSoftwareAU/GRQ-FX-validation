# Security policy

This document explains how to report a security issue with the GRQ FX
Validation Dashboard and the procedure the maintainers follow to respond
to a compromised dependency under time pressure (issue #84).

## Reporting a vulnerability

Please report suspected vulnerabilities — including a suspected
supply-chain compromise of one of our dependencies — privately by email to:

- **<service@stsoftware.com.au>**

Include the affected component, a description of the issue and, where
possible, reproduction steps. Do **not** open a public GitHub issue for an
undisclosed vulnerability. We aim to acknowledge a report within two
business days and will keep you informed as we investigate.

## Supported versions

The dashboard is a continuously deployed Progressive Web App. GitHub Pages
serves a single live instance built from the `Develop` branch, so there is
no parallel release stream to back-port fixes to — security fixes are rolled
forward into the next deployment, which every visitor receives automatically
on their next load.

| Version                          | Supported          |
| -------------------------------- | ------------------ |
| Latest deployed (live `Develop`) | :white_check_mark: |
| Any earlier cached build         | :x:                |

If you are running a fork or a self-hosted copy, only the latest commit on
`Develop` is supported. Re-deploy from the current `Develop` head to pick up
security fixes.

## Emergency-bump procedure

When a supply-chain compromise of a dependency is disclosed, response speed
matters more than process. The maintainer on call fast-tracks a fix as
follows:

1. **Update** the affected package. This is a [Deno](https://deno.com/)
   project, so bump it with `deno outdated --update <pkg>` (or trigger the
   *Deno Dependency Updates* workflow from the Actions tab via
   `workflow_dispatch`, started on `Develop`, as it proposes a pull request
   only from the default branch). Internal `stSoftwareAU/*` packages may be
   bumped immediately; external packages otherwise sit behind Renovate's
   24-hour quarantine (see [`renovate.json`](renovate.json)).
2. **Verify** the result with `deno audit` and the full quality gate,
   `./quality.sh`. The `--frozen` lock check in `quality.sh` confirms
   `deno.lock` is re-pinned to the new, audited bytes.
3. **Fast-track** the pull request against `Develop`: flag it as a security
   fix, request an expedited review and merge once the quality gate is
   green.

### Automated OSV-driven security updates

Renovate also raises security-update PRs automatically. With
`osvVulnerabilityAlerts` enabled in [`renovate.json`](renovate.json), it
queries the OSV advisory database — the same source `deno audit` uses —
for the `deno_std` URL imports and CDN libraries the custom managers
track, datasources GitHub's native vulnerability-alert API never sees. A
confirmed security bump is exempt from the 24-hour `minimumReleaseAge`
quarantine (`vulnerabilityAlerts.minimumReleaseAge: "0 hours"`) and is
tagged with a `security` label so it can be fast-tracked per the
emergency-bump procedure above. This is the automated counterpart to the
manual override below; both leave the 24-hour default intact for every
routine update.

### Bypassing the 24-hour quarantine for an actively-exploited CVE

Renovate quarantines every external dependency update for 24 hours
(`minimumReleaseAge: "24 hours"` in [`renovate.json`](renovate.json)) so a
freshly-published — and therefore not-yet-flagged — version cannot land
instantly. That window is the right default, but when a CVE is being
**actively exploited** the fix must land sooner. The agreed fast-lane is:

- A maintainer may **bypass the 24-hour quarantine** by bumping the
  dependency by hand (`deno outdated --update <pkg>`, or the *Deno
  Dependency Updates* workflow via `workflow_dispatch`, started on
  `Develop`) and opening a pull request directly. Renovate's release-age
  gate only governs the Renovate-raised PRs — a hand-raised PR is the
  documented override and does not wait out the window.
- The override **skips the waiting period, not the safety checks.** The PR
  must still pass `deno audit` and `./quality.sh` (including the `--frozen`
  `deno.lock` integrity check) and be **reviewed** by a second maintainer
  before merge. Do **not** lower or disable the quarantine in
  `renovate.json` to push a fix through — the override is per-PR and
  leaves the 24-hour default intact for every other update.

## Dependency-update credentials

`.github/workflows/deno-outdated.yml` is the only workflow here that pushes
a branch or opens a pull request. It runs every Monday by itself and waits
for nobody.

- The `outdated` job runs the dependency tooling. It can only read the
  repository, and passes its result on as a patch.
- The `propose` job applies the patch, mints a GitHub App token and opens
  the pull request. It runs no dependency tooling.
- The App token covers this repository only, with **Contents** and
  **Pull requests** write access. It lasts at most one hour and is revoked
  when the job ends. Each run mints its own, so there is nothing to renew.
- No key or token is stored. The App trusts the workflow's own GitHub
  Actions identity (OIDC).
- A pull request opened by the App starts the normal checks. One opened
  with `GITHUB_TOKEN` does not.

There is no fallback. If the App cannot issue a token, the mint step retries
network and server errors a few times, then the run fails and no pull
request is opened. The step's log says why.

An organisation administrator sets this up once:

1. Install a private, organisation-owned GitHub App on this repository with
   **Contents** and **Pull requests** write access and nothing more.
2. Add one trust policy to that App: repository
   `stSoftwareAU/GRQ-FX-validation`, workflow
   `.github/workflows/deno-outdated.yml`, branch `Develop`, events `schedule`
   and `workflow_dispatch`.
3. Set the `DEPENDENCY_UPDATE_APP_CLIENT_ID` Actions variable to the App's
   client ID.

Until that is done, a run that finds an update fails at the mint step; a run
that finds none passes.

The pattern is VibeCoder's [GitHub App identity](https://github.com/stSoftwareAU/VibeCoder/blob/main/docs/GITHUB-APP-IDENTITY.md)
contract. `tests/workflow-credentials.test.js` fails the build if a workflow
here reads a shared push secret, opens a pull request with any other token,
or gains a write permission.

For the broader contribution workflow, see
[`CONTRIBUTING.md`](CONTRIBUTING.md).
