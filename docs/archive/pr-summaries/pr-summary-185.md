## Summary

Port the SBOM generator and the local server from TypeScript to
standard-library Python, and move both test suites to Python unittest
(steps 3 to 6 of 6). None of this is on Develop yet: Develop has the
TypeScript generator and server, and version 1.0.113.

Part of #185

- [x] Port the SBOM generator and its tests, and retire the TypeScript ones.
- [x] Port the server and launcher and their tests, and retire the TypeScript ones.
- [x] Run the SBOM and accessibility workflows on the Python.

## Behaviour changes

These differ from Develop and take effect on merge:

- **SBOM input errors:** a missing or unreadable `deno.lock`, `docs/index.html`,
  `docs/sw.js` or `docs/index.js` now fails the command with exit 1 and writes
  nothing. Before, it counted as empty and an SBOM was written with exit 0.
- **SBOM tool name:** the SBOM names `gen-sbom.py` as its tool, not `gen-sbom.ts`.
- **Server port:** an invalid port now ends with exit 2, and port 0 means a port
  the OS chooses. Before, both started the server on port 8000.
- **Server symlinks:** a symlink that leads outside `docs/` is now refused with 404.

## Design

`scripts/gen-sbom.py` reads the same inputs as before and writes the same
components, in the same order.

`helpers/server.py::locate_asset` normalises the whole path, then resolves
symlinks and checks that the result is under `docs/`. The server reads the
resolved file and takes the MIME type from the normalised name. So a path that
normalises to the docs root, such as `/directory/..`, serves the dashboard as
`text/html`, and a `styles.css` symlink stays `text/css`. The server binds to
loopback and keeps the routes, cache headers and generic error bodies.

`helpers/server.sh` starts Python with exec. The accessibility workflow serves
with the same server. It still runs on pull requests and on pushes to Develop,
and now also when `helpers/server.py` or `helpers/server.sh` changes. The SBOM
workflow now also runs on pull requests into `milestone/*` branches.

Deno stays for the remaining TypeScript tests.

## Tests

- `tests/test_gen_sbom.py` replaces `tests/gen-sbom.test.ts` (19 cases), and adds
  the real command, its failures and scoped or `@` asset URLs. The expected tool
  name is the only changed value.
- `tests/test_server.py` replaces `tests/server-path-traversal.test.ts` (11 cases),
  and adds the real command, the Bash launcher, symlink escapes, invalid ports and
  the MIME type of a path that normalises to the docs root.
- `tests/sbom-workflow.test.js` runs the workflow's own Generate SBOM command on a
  fixture. The checks for `setup-deno` and `.deno-version` are gone, because that
  job no longer installs Deno.
- `tests/accessibility-workflow.test.js` runs the workflow's serve-and-scan step
  with a stand-in for the scanner. It does not run pa11y itself.
- `tests/deno-lock-integrity.test.js` no longer lists the retired server.

Checked on this branch: 70 Python and 358 Node tests pass. The SBOM from
Develop's TypeScript generator and the one from the Python generator list the
same components, checksums included.
