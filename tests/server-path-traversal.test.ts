// Path-traversal regression tests for helpers/server.py.
//
// Australian English: these tests verify that requests cannot escape the
// `docs/` sandbox via `..` segments, URL-encoded `%2e%2e%2f`, absolute
// paths, or null-byte tricks. They guard issue #15 — a malicious page (or
// any LAN attacker, on older Deno releases) must not be able to read
// arbitrary files reachable by the dev-server's user account.
//
// Date: 21-May-2026

import { join, resolve } from "https://deno.land/std@0.208.0/path/mod.ts";
import {
  assert,
  assertEquals,
  assertNotEquals,
} from "https://deno.land/std@0.208.0/assert/mod.ts";

import {
  DOCS_ROOT,
  getFilePath,
  getMimeType,
  handleRequest,
  readFailureResponse,
  startPythonServer,
} from "./server-adapter.ts";

Deno.test("getFilePath - root URL maps to docs/index.html", () => {
  const expected = resolve(DOCS_ROOT, "index.html");
  assertEquals(getFilePath("/"), expected);
});

Deno.test("getFilePath - empty path maps to docs/index.html", () => {
  const expected = resolve(DOCS_ROOT, "index.html");
  assertEquals(getFilePath(""), expected);
});

Deno.test("getFilePath - docs/ prefix is stripped", () => {
  const expected = resolve(DOCS_ROOT, "list.html");
  assertEquals(getFilePath("/docs/list.html"), expected);
});

Deno.test("getFilePath - nested data file resolves under docs", () => {
  const expected = resolve(DOCS_ROOT, "2025-07-27/predictions.json");
  assertEquals(getFilePath("/2025-07-27/predictions.json"), expected);
});

Deno.test("getFilePath - rejects parent-directory traversal", () => {
  assertEquals(getFilePath("/../helpers/server.ts"), null);
  assertEquals(getFilePath("/../../etc/passwd"), null);
  assertEquals(getFilePath("/docs/../helpers/server.ts"), null);
});

Deno.test("getFilePath - rejects URL-encoded parent-directory traversal", () => {
  // %2e%2e%2f decodes to ../
  assertEquals(getFilePath("/%2e%2e/%2e%2e/etc/passwd"), null);
  assertEquals(getFilePath("/%2e%2e%2fhelpers/server.ts"), null);
});

Deno.test("getFilePath - rejects absolute paths", () => {
  assertEquals(getFilePath("//etc/passwd"), null);
  assertEquals(getFilePath("/%2fetc/passwd"), null);
});

Deno.test("getFilePath - rejects null-byte injection", () => {
  // Null bytes are rejected outright — they are never valid in file paths
  // and have historically been used to bypass extension checks.
  assertEquals(getFilePath("/index.html%00.png"), null);
});

Deno.test("getFilePath - resolved path is contained within DOCS_ROOT", () => {
  // Sanity: any non-null result must be strictly inside the docs root.
  const samples = [
    "/",
    "/index.html",
    "/docs/list.html",
    "/2025-07-27/predictions.json",
  ];
  for (const url of samples) {
    const result = getFilePath(url);
    assertNotEquals(result, null, `expected ${url} to resolve`);
    if (result !== null) {
      // result must start with DOCS_ROOT + path separator OR equal DOCS_ROOT
      const prefix = DOCS_ROOT.endsWith("/") ? DOCS_ROOT : DOCS_ROOT + "/";
      if (!result.startsWith(prefix) && result !== DOCS_ROOT) {
        throw new Error(`${url} resolved outside DOCS_ROOT: ${result}`);
      }
    }
  }
});

// Keep the original no-leak assertions; the wire test now starts Python itself.
Deno.test("handleRequest returns 404 for path-traversal requests with no file contents", async () => {
  const traversals = [
    "/../helpers/server.ts",
    "/../../etc/passwd",
    "/docs/../helpers/server.ts",
    "/%2e%2e/%2e%2e/etc/passwd",
    "/%2e%2e%2fhelpers/server.ts",
    "//etc/passwd",
    "/%2fetc/passwd",
    "/index.html%00.png",
  ];
  for (const path of traversals) {
    const url = `http://127.0.0.1/${path.replace(/^\//, "")}`;
    const response = await handleRequest(new Request(url));
    assertEquals(
      response.status,
      404,
      `Expected 404 for traversal path ${path}, got ${response.status}`,
    );
    const body = await response.text();
    // Body must not contain anything that looks like a file outside the
    // sandbox — the server's "Not Found" string is the only acceptable
    // payload.
    assertEquals(
      body.toLowerCase().includes("import"),
      false,
      `Response for ${path} leaked source code: ${body.slice(0, 120)}`,
    );
    assertEquals(
      body.includes("root:") || body.includes("/bin/"),
      false,
      `Response for ${path} leaked /etc/passwd-like contents: ${
        body.slice(0, 120)
      }`,
    );
  }
});

Deno.test("Dev server bound to 127.0.0.1 refuses path traversal over the wire", async () => {
  const server = await startPythonServer();
  try {
    const addr = server.addr;
    // Sanity check: the server reports a loopback bind address. This is
    // the behavioural equivalent of the deleted source-grep —
    // The Python server reports the address it actually bound.
    assertEquals(
      addr.hostname,
      "127.0.0.1",
      `Expected dev server to bind to 127.0.0.1, bound to ${addr.hostname}`,
    );
    // Now exercise the path-traversal guard through a real TCP request.
    const url = `http://127.0.0.1:${addr.port}/%2e%2e/%2e%2e/etc/passwd`;
    const response = await fetch(url);
    const body = await response.text();
    assertEquals(response.status, 404);
    assert(
      !body.includes("root:") && !body.includes("/bin/"),
      `Live server leaked /etc/passwd-like contents: ${body.slice(0, 120)}`,
    );
  } finally {
    await server.stop();
  }
});

Deno.test("getFilePath - rejects malformed encoding and null bytes", () => {
  for (const path of ["/%", "/%GG", "/%C0%AF", "/%FF", "/index.html%00.png"]) {
    assertEquals(getFilePath(path), null, path);
  }
  assertEquals(getFilePath("/index.html"), resolve(DOCS_ROOT, "index.html"));
});

Deno.test("Python server keeps MIME, content, cache headers and errors", async () => {
  const root = await Deno.realPath(
    await Deno.makeTempDir({ prefix: "server-contract-" }),
  );
  let server;
  try {
    const content = "body { display: block; }";
    await Deno.writeTextFile(join(root, "asset-content"), content);
    await Deno.writeTextFile(join(root, "index.html"), "<h1>dashboard</h1>");
    await Deno.symlink(join(root, "asset-content"), join(root, "styles.css"));
    await Deno.mkdir(join(root, "directory"));
    server = await startPythonServer(root);
    for (const path of ["/", "/docs", "/docs/", "/index.html"]) {
      const response = await fetch(
        `http://127.0.0.1:${server.addr.port}${path}`,
      );
      assertEquals(response.status, 200);
      assertEquals(response.headers.get("content-type"), "text/html");
      assertEquals(await response.text(), "<h1>dashboard</h1>");
    }
    const response = await fetch(
      `http://127.0.0.1:${server.addr.port}/styles.css?build=1`,
    );
    assertEquals(response.status, 200);
    assertEquals(response.headers.get("content-type"), "text/css");
    assertEquals(await response.text(), content);
    assertEquals(
      response.headers.get("cache-control"),
      "no-cache, no-store, must-revalidate",
    );
    assertEquals(response.headers.get("pragma"), "no-cache");
    assertEquals(response.headers.get("expires"), "0");
    for (
      const [path, text] of [["/missing", "File Not Found"], [
        "/directory",
        "Not Found",
      ], ["/%GG", "Not Found"]]
    ) {
      const response = await fetch(
        `http://127.0.0.1:${server.addr.port}${path}`,
      );
      assertEquals(response.status, 404);
      assertEquals(await response.text(), text);
    }
    assertEquals(getMimeType("APP.CSS"), "text/css");
    assertEquals(getMimeType("unknown"), "application/octet-stream");
  } finally {
    if (server) await server.stop();
    await Deno.remove(root, { recursive: true });
  }
});

Deno.test("getFilePath - rejects symlink escapes after normalising the whole path", async () => {
  const root = await Deno.realPath(
    await Deno.makeTempDir({ prefix: "server-sandbox-" }),
  );
  try {
    const docs = join(root, "docs");
    const outside = join(root, "outside");
    await Deno.mkdir(docs);
    await Deno.mkdir(outside);
    await Deno.writeTextFile(join(docs, "safe.txt"), "allowed");
    await Deno.writeTextFile(join(outside, "secret.txt"), "outside content");
    await Deno.symlink(outside, join(docs, "link"));
    for (
      const path of [
        "/../outside/secret.txt",
        "/link/secret.txt",
        "/missing/../link/secret.txt",
        "/missing/../../outside/secret.txt",
      ]
    ) {
      assertEquals(getFilePath(path, docs), null, path);
    }
    assertEquals(
      getFilePath("/missing/../safe.txt", docs),
      join(docs, "safe.txt"),
    );
    const server = await startPythonServer(docs);
    try {
      const response = await fetch(
        `http://127.0.0.1:${server.addr.port}/link/secret.txt`,
      );
      assertEquals(response.status, 404);
      assertEquals(await response.text(), "Not Found");
    } finally {
      await server.stop();
    }
  } finally {
    await Deno.remove(root, { recursive: true });
  }
});

Deno.test("handleRequest returns a generic 500 on an asset read failure", () => {
  const result = readFailureResponse();
  assertEquals(result.status, 500);
  assertEquals(result.headers["Content-Type"], "text/plain;charset=UTF-8");
  assertEquals(atob(result.body), "Internal Server Error");
});
