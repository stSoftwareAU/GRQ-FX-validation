# PR Summary — PR #180

## Summary

Every `denoland/setup-deno` step in CI now reads its version from a new
`.deno-version` file (`2.9.9`) instead of asking for `deno-version: v2.x`.
CI used to install whatever the newest Deno 2.x was on the day it ran; it now
installs exactly Deno 2.9.9, the same release the hosts will read from the
same file. Moving to a new Deno is a one-line change. This is phase 0
("freeze") of the Deno migration.

```diff
       - uses: denoland/setup-deno@667a34cdef165d8d2b2e98dde39547c9daac7282
         with:
-          deno-version: v2.x
+          deno-version-file: .deno-version
```

Seven steps change, across `ci.yml` (quality and version-guard),
`deno-quality.yml`, `deno-audit.yml`, `deno-outdated.yml`, `sbom.yml` and
`markdown-lint.yml`. The setup-deno SHA pin and its comment are unchanged.
`deno-version-file` is read from the workspace, and every one of those jobs
already runs `actions/checkout` before setup-deno.

No app-shell file under `docs/` changes, so no PWA version bump is needed.

## Evidence

CI-configuration change only — there is no web interface to screenshot.

Red, before the workflows changed:

```console
$ node --test tests/deno-version-pin.test.js tests/deno-audit-workflow.test.js \
    tests/deno-outdated-workflow.test.js tests/deno-quality-workflow.test.js \
    tests/sbom-workflow.test.js
not ok - workflow reads the Deno version from .deno-version   (x4)
not ok - .deno-version holds one exact Deno 2.9.x release
not ok - every setup-deno step reads .deno-version, never deno-version
# pass 40
# fail 6
```

Green, after:

```console
$ node --test tests/*.test.js
# pass 331
# fail 0
```

## Test Plan

- `tests/deno-version-pin.test.js` (new) — parses every workflow and asserts
  that each setup-deno step sets `deno-version-file: .deno-version` and no
  `deno-version`, that `actions/checkout` runs earlier in the same job, and
  that `.deno-version` holds one exact `2.9.x` release.
- The `deno-version: v2.x` assertion in the `deno-quality`, `deno-audit`,
  `deno-outdated` and `sbom` workflow tests is updated, not removed: each now
  asserts `deno-version-file: .deno-version` and the absence of
  `deno-version`.
- The Deno suite (`tests/*.test.ts`) is unchanged; `deno-quality.yml` gates
  it in CI.
