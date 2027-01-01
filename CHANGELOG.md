# Changelog

All notable changes to the GRQ FX Validation Dashboard are documented in this
file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

> **Note on versioning.** The published PWA carries an auto-incrementing
> `major.minor.patch` build version (see
> [`VERSION_SYSTEM.md`](VERSION_SYSTEM.md)) that the `scripts/pre-commit` hook
> bumps on every change under `docs/`. This changelog records *notable* changes
> for human readers and does not list every automated patch bump.

## [Unreleased]

### Changed

- Move server assertions to Python unittest, exercise the actual launcher and
  preserve the in-root CSS symlink MIME regression check.

- Run the local and accessibility servers with standard-library Python, keeping
  loopback binding, routes, cache headers and normalised-name MIME types for
  in-root symlinks; reject traversal, malformed paths and symlink escapes.

- Move the SBOM assertions to Python unittest and remove the temporary TypeScript
  bridge; retain parsing, checksums, deduplication and deterministic ordering.

- Generate the CycloneDX SBOM with standard-library Python, preserving browser
  checksums and the remaining Deno inventory; input and output errors fail CI.

### Added

- `CONTRIBUTING.md` says which failures get a blameless incident review, what it
  records and how to keep it safe for a public repository.
- `CONTRIBUTING.md` — toolchain setup (Deno + Node), how to run `./quality.sh`,
  the `scripts/pre-commit` version-bump workflow and the pull request process
  against `Develop` (issue #79).
- `CHANGELOG.md` — this file, following the Keep a Changelog format (issue #79).

### Security

- CI workflows now run on exact patched Node.js releases (22.24.0 and 26.15.1)
  and fail if the runner provides any other version (issue #181).

- The weekly Deno update opens its pull request with a one-hour GitHub App
  token for this repository. The shared `ACTIONS_PUSH` token and the
  `GITHUB_TOKEN` fallback are gone, so the run fails when the App cannot
  issue a token (issue #202).
