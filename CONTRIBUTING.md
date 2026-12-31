# Contributing to GRQ FX Validation Dashboard

Thanks for your interest in improving the GRQ FX Validation Dashboard — a
JAMstack Progressive Web App that validates AI FX predictions against actual
rates over time. This guide collects everything you need to set up the
toolchain, run the quality gate, follow the version-bump workflow and open a
pull request. It consolidates knowledge that was previously scattered across
[`README.md`](README.md), [`SETUP_SUMMARY.md`](SETUP_SUMMARY.md) and
[`VERSION_SYSTEM.md`](VERSION_SYSTEM.md).

## Code of conduct

Be respectful and constructive. We follow the spirit of the
[Open Source Guides](https://opensource.guide/) — assume good intent, keep
feedback specific, and focus on the change rather than the contributor.

## Toolchain

The project ships as a static site with **no build step**, but the test and
quality tooling needs three runtimes:

- **Python 3.10+** — standard-library scripts and unittest (`tests/test_*.py`).
- **[Deno](https://deno.com/)** (v2.x) — runs the local dev server
  (`helpers/server.ts`) and the TypeScript test suite (`tests/*.test.ts`).
- **[Node.js](https://nodejs.org/)** (v20+) — runs the JavaScript test suite
  (`tests/*.test.js`) via the built-in `node --test` runner.

No `npm install` is required: the Node tests rely only on the standard library
(`node:test`, `node:assert`), and Deno fetches and integrity-pins its imports
through `deno.lock`.

## Getting started

1. **Fork and clone** the repository.
2. **Install the git hooks** so your commits get an automatic version bump:

   ```bash
   ./setup-hooks.sh
   ```

3. **Run the local dev server** to preview the dashboard:

   ```bash
   helpers/server.sh
   ```

   This serves the `docs/` directory over loopback using the Deno
   implementation in `helpers/server.ts`.

## Running the quality gate

Always run the full quality gate before opening a pull request. The same
script runs in CI and must pass before a deploy job will publish to GitHub
Pages:

```bash
./quality.sh < /dev/null
```

The gate runs:

- the **Python** suite — `python3 -B -m unittest discover -s tests -p 'test_*.py'`,
- the **Node.js** test suite — `node --test tests/*.test.js`, and
- the **Deno** test suite — `deno test --frozen --allow-read --allow-run=python3
  --allow-net=127.0.0.1 tests/*.test.ts`.

Redirect stdin from `/dev/null` (`< /dev/null`) so the run never blocks waiting
for input. CI additionally runs Markdown lint, ShellCheck, actionlint,
Gitleaks, Semgrep, `dependency-review`, a `pa11y-ci` accessibility check and a
Deno dependency audit — see the **Quality Gate** section of
[`README.md`](README.md) for the full list.

### Writing tests

- Put Python tests in `tests/test_*.py`, Node tests in `tests/*.test.js` and Deno tests in `tests/*.test.ts`.
- Tests must call real functions with test data and assert on the result
  (return value, exit code or side effect). Do **not** grep source text.
- Cover the happy path, at least one error path and the relevant edge cases.

## The version-bump workflow

The dashboard is a PWA, so cached clients only pick up new assets when the
`VERSION` string changes. A `scripts/pre-commit` git hook handles this for you:
whenever a commit touches the `docs/` directory it auto-increments the patch
version and keeps every version reference (the `VERSION` constant in
`docs/index.js`, the cache-bust query strings and version span in
`docs/index.html`, the `sw.js?v=` string in `docs/sw-register.js` and the
`grq-fx-*` cache names in `docs/sw.js`) in lock-step.

```mermaid
flowchart LR
    A[Edit docs/*] --> B[git commit]
    B --> C{scripts/pre-commit}
    C -->|docs changed| D[Patch version++<br/>in all files]
    C -->|no docs change| E[Commit unchanged]
    D --> F[Files re-staged<br/>and committed]
```

Install the hook once with `./setup-hooks.sh`. Because the hook only runs for
contributors who have installed it, a fail-only CI **version-guard** job
re-checks consistency and bump-on-change on every pull request. See
[`VERSION_SYSTEM.md`](VERSION_SYSTEM.md) for the full details.

If you ever need to bump manually, edit the `VERSION` constant in
`docs/index.js` and update the matching references in `docs/index.html`,
`docs/sw.js` and `docs/sw-register.js` so they all agree.

## Pull request workflow

1. **Branch off `Develop`** — `Develop` is the default branch and the base for
   all pull requests.
2. Make focused changes with clear commit messages that reference the relevant
   issue (e.g. `Add CHANGELOG.md (issue #79)`).
3. Add or update tests and a `## [Unreleased]` entry in
   [`CHANGELOG.md`](CHANGELOG.md) describing your change.
4. Run `./quality.sh < /dev/null` and make sure it passes cleanly.
5. **Open a pull request against `Develop`** and fill in what changed and why.
6. Address review feedback; once CI is green and the change is approved it will
   be merged and deployed to GitHub Pages.

## Incident reviews

A significant failure should leave the project stronger, not only repaired. Some
failures therefore get a short written review as well as a fix.

- **When:** wrong rates, predictions or accuracy figures were published on the
  dashboard, or the same failure keeps coming back. An isolated bug whose fix
  and test say it all needs no review.
- **Contain first.** Correct or withdraw the wrong output, then write the
  review. A review never holds back a merge or a deployment.
- **What to write:** what failed and what it reached, a dated timeline, the
  commits and data dates involved, confirmed causes kept apart from suspected
  ones, which check missed it, and what worked. Write "unknown" rather than
  guess.
- **Blameless.** Describe the check, default or signal that was missing, never a
  person or an automated agent.
- **Follow up:** each preventative action gets its own issue and a test that
  fails without the fix, checked by someone other than its author.
- **Where:** a comment on the issue for the failure, so it stays easy to find.
- **Keep it public-safe.** This repository is public. Leave out credentials,
  host names, account details and anything from a private system. Report a
  security vulnerability through [`SECURITY.md`](SECURITY.md), not in an issue.

## Style

- Use **Australian English** spelling in code, comments and documentation
  (colour, behaviour, organisation, favour, centre).
- Keep Markdown lint-clean against `.markdownlint-cli2.jsonc`.
- Prefer small, focused files and changes.

Thanks for contributing!
