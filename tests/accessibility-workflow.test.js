// Regression tests for the Accessibility (pa11y) workflow (issue #78).
//
// The dashboard is a public-facing PWA but no automated accessibility
// gate ran in CI, so a11y regressions were invisible to the test suite.
// This workflow runs pa11y-ci against the static site to catch WCAG 2.1
// AA violations before they reach the live Pages deploy. These tests
// parse the workflow into a JavaScript object (per issue #42) and assert
// on its structured behaviour rather than the raw YAML text, so a
// maintainer reformatting the file does not break the suite.
//
// Australian English: behaviour, colour, organisation.

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import net from "node:net";
import { spawnSync } from "node:child_process";
import { branchMatchesFilters, loadWorkflow, parseYaml, workflowPath } from "./_workflow-yaml.js";

const WORKFLOW = "accessibility.yml";
const SHA_RE = /^[0-9a-f]{40}$/;
const CONFIG_PATH = path.join(path.resolve(process.cwd()), "pa11yci.json");

function steps() {
  return loadWorkflow(WORKFLOW).jobs.accessibility.steps;
}

test("accessibility workflow file exists", () => {
  assert.ok(
    fs.existsSync(workflowPath(WORKFLOW)),
    `Expected workflow at ${workflowPath(WORKFLOW)}`,
  );
});

test("workflow declares the expected name and triggers", () => {
  const wf = loadWorkflow(WORKFLOW);
  assert.equal(wf.name, "Accessibility");
  assert.ok(wf.on, "workflow must declare an `on:` block");
  assert.ok("pull_request" in wf.on, "workflow must run on pull_request events");
  assert.equal("push" in wf.on, false, "accessibility is checked before merge on PRs");
});

test("workflow uses pinned commit SHAs for third-party actions", () => {
  const required = ["actions/checkout", "actions/setup-node"];
  for (const action of required) {
    const step = steps().find(
      (s) => typeof s.uses === "string" && s.uses.startsWith(`${action}@`),
    );
    assert.ok(step, `expected a step that uses ${action}`);
    const ref = step.uses.split("@")[1];
    assert.match(
      ref,
      SHA_RE,
      `${action} must be pinned to a 40-character commit SHA (saw '${ref}')`,
    );
  }
});

test("workflow installs a pinned pa11y-ci and runs it", () => {
  const install = steps().find(
    (s) => typeof s.run === "string" && /npm install -g pa11y-ci@/.test(s.run),
  );
  assert.ok(install, "expected a step that installs a pinned pa11y-ci");
  assert.match(
    install.run,
    /pa11y-ci@\d+\.\d+\.\d+/,
    "pa11y-ci must be pinned to an explicit version",
  );
  const run = steps().find(
    (s) => typeof s.run === "string" && /\bpa11y-ci --config pa11yci\.json\b/.test(s.run),
  );
  assert.ok(run, "expected a step that runs pa11y-ci against pa11yci.json");
});

test("workflow declares a tight job timeout", () => {
  const job = loadWorkflow(WORKFLOW).jobs.accessibility;
  assert.ok(
    typeof job["timeout-minutes"] === "number" &&
      job["timeout-minutes"] >= 1 && job["timeout-minutes"] <= 60,
    `accessibility job must declare a timeout-minutes in [1, 60], saw ${job["timeout-minutes"]}`,
  );
});

test("workflow cancels superseded runs via a concurrency block", () => {
  const wf = loadWorkflow(WORKFLOW);
  assert.ok(wf.concurrency, "workflow must declare a top-level concurrency block");
  assert.equal(wf.concurrency["cancel-in-progress"], true);
});

test("workflow uses least-privilege permissions", () => {
  const wf = loadWorkflow(WORKFLOW);
  const top = wf.permissions ?? {};
  const job = wf.jobs.accessibility.permissions ?? {};
  const contents = job.contents ?? top.contents;
  assert.equal(
    contents,
    "read",
    "contents permission must be 'read' for the accessibility job",
  );
});

test("pa11yci config is present and enforces WCAG2AA on the PWA entry point", () => {
  assert.ok(fs.existsSync(CONFIG_PATH), `Expected pa11y config at ${CONFIG_PATH}`);
  const parsed = JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8"));
  assert.equal(parsed.defaults?.standard, "WCAG2AA", "must enforce WCAG 2.1 AA");
  assert.ok(Array.isArray(parsed.urls) && parsed.urls.length > 0, "urls must be a non-empty array");
  assert.ok(
    parsed.urls.some((u) => /index\.html$/.test(u)),
    "urls must include the PWA entry point index.html",
  );
  // Chromium must run with --no-sandbox so headless Chrome launches as
  // root on the CI runner.
  const args = parsed.defaults?.chromeLaunchConfig?.args ?? [];
  assert.ok(
    args.includes("--no-sandbox"),
    "chromeLaunchConfig must pass --no-sandbox for the CI runner",
  );
});

test("checkout does not persist the workflow token in .git/config", () => {
  // Issue #120: actions/checkout writes GITHUB_TOKEN into .git/config as
  // an auth header by default, where any later step in the job — a
  // compromised npm dependency, an injected script — can read it and act
  // as the token. This job only reads the checked-out tree, so the
  // credential must not be persisted to disk.
  const checkout = steps().find(
    (s) => typeof s.uses === "string" && s.uses.startsWith("actions/checkout@"),
  );
  assert.ok(checkout, "expected a step that uses actions/checkout");
  assert.equal(
    checkout.with?.["persist-credentials"],
    false,
    "actions/checkout must set persist-credentials: false",
  );
});

// Issue #143: milestone sub-issue PRs merge into a shared
// `milestone/<name>` branch before a single rollup PR reaches Develop.
// GitHub's `*` glob stops at `/`, so a filter of ["Develop"] left every
// milestone PR unchecked by this accessibility gate — a docs/PWA a11y
// regression stayed invisible until the rollup PR, after other
// sub-issue work had built on top of it.

test("accessibility scan runs on a milestone branch PR", () => {
  const wf = loadWorkflow(WORKFLOW);
  const branches = wf.on.pull_request?.branches;
  assert.equal(
    branchMatchesFilters(branches, "milestone/scan-20260910"),
    true,
    `pull_request.branches (${JSON.stringify(branches)}) must select ` +
      "milestone/<name> branches so milestone PRs are scanned",
  );
});

test("accessibility scan still runs on a Develop PR", () => {
  const wf = loadWorkflow(WORKFLOW);
  const branches = wf.on.pull_request?.branches;
  assert.equal(
    branchMatchesFilters(branches, "Develop"),
    true,
    "pull_request.branches must still select 'Develop'",
  );
});

async function workflowFixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "accessibility-server-"));
  t.after(() => fs.rmSync(root, { recursive: true }));
  fs.mkdirSync(path.join(root, "helpers"));
  fs.mkdirSync(path.join(root, "docs"));
  fs.mkdirSync(path.join(root, "bin"));
  fs.copyFileSync("helpers/server.py", path.join(root, "helpers/server.py"));
  fs.writeFileSync(path.join(root, "docs/index.html"), "<h1>workflow fixture</h1>");
  const listener = net.createServer();
  await new Promise((resolve, reject) => {
    listener.once("error", reject);
    listener.listen(0, "127.0.0.1", resolve);
  });
  const port = listener.address().port;
  await new Promise((resolve) => listener.close(resolve));
  fs.writeFileSync(path.join(root, "pa11yci.json"), JSON.stringify({urls: [`http://127.0.0.1:${port}/index.html`]}));
  // The browser scanner is outside this wiring test; this stub checks the live server it receives.
  fs.writeFileSync(path.join(root, "bin/pa11y-ci"), `#!/usr/bin/env python3
import json, sys, urllib.request
assert sys.argv[1:] == ["--config", "pa11yci.json"]
with open("pa11yci.json") as stream:
    url = json.load(stream)["urls"][0]
with urllib.request.urlopen(url, timeout=2) as response:
    assert response.status == 200
    assert response.headers["Content-Type"] == "text/html"
    assert response.headers["Cache-Control"] == "no-cache, no-store, must-revalidate"
    assert response.read() == b"<h1>workflow fixture</h1>"
print("scanner received Python server content")
`, {mode: 0o755});
  return {root, port};
}

function runServeStep(wf, fixture) {
  const step = wf.jobs.accessibility.steps.find((s) => s.name === "Serve docs and run accessibility checks");
  assert.equal(typeof step?.run, "string", "missing serve-and-scan command");
  return spawnSync("bash", ["-euo", "pipefail", "-c", step.run.replaceAll("8080", String(fixture.port))], {
    cwd: fixture.root, encoding: "utf8", timeout: 15000,
    env: {...process.env, PATH: `${path.join(fixture.root, "bin")}${path.delimiter}${process.env.PATH}`},
    stdio: ["ignore", "pipe", "pipe"],
  });
}

function assertServeStep(wf, fixture) {
  const result = runServeStep(wf, fixture);
  assert.equal(result.status, 0, result.error?.message ?? result.stderr);
  assert.ok(result.stdout.includes("scanner received Python server content"));
}

test("accessibility workflow serves Python content to the scanner", async (t) => {
  assertServeStep(loadWorkflow(WORKFLOW), await workflowFixture(t));
});

test("accessibility server wiring accepts literal blocks and comments", async (t) => {
  const run = steps().find((s) => s.name === "Serve docs and run accessibility checks").run;
  const wf = parseYaml(`jobs:
  accessibility:
    steps:
      # Start the server before scanning.
      # YAML layout does not change the command.
      - name: Serve docs and run accessibility checks
        run: |
${run.trimEnd().split("\n").map((line) => "          " + line).join("\n")}
`);
  assertServeStep(wf, await workflowFixture(t));
});

test("accessibility wiring rejects a retired or commented server command", async (t) => {
  for (const replacement of ["python3 -B helpers/server.ts", "# python3 -B helpers/server.py"]) {
    const fixture = await workflowFixture(t);
    const wf = loadWorkflow(WORKFLOW);
    const step = wf.jobs.accessibility.steps.find((s) => s.name === "Serve docs and run accessibility checks");
    step.run = step.run.replace("python3 -B helpers/server.py", replacement).replace("--retry 30", "--retry 0");
    assert.throws(() => assertServeStep(wf, fixture));
  }
});

test("accessibility workflow propagates scanner failure and stops its server", async (t) => {
  const fixture = await workflowFixture(t);
  fs.appendFileSync(path.join(fixture.root, "bin/pa11y-ci"), "sys.exit(7)\n");
  const result = runServeStep(loadWorkflow(WORKFLOW), fixture);
  assert.equal(result.status, 7, result.stderr);
  assert.ok(result.stdout.includes("scanner received Python server content"));
  await assert.rejects(fetch(`http://127.0.0.1:${fixture.port}/index.html`));
});

function assertServerPaths(wf) {
  const paths = wf.on.pull_request.paths;
  for (const file of ["helpers/server.py", "helpers/server.sh"]) {
    assert.ok(paths.includes(file), `server change must trigger accessibility: ${file}`);
  }
}

test("accessibility runs when the Python server or launcher changes", () => {
  assertServerPaths(loadWorkflow(WORKFLOW));
});

test("accessibility rejects missing server path filters", () => {
  for (const file of ["helpers/server.py", "helpers/server.sh"]) {
    const wf = loadWorkflow(WORKFLOW);
    wf.on.pull_request.paths = wf.on.pull_request.paths.filter((path) => path !== file);
    assert.throws(() => assertServerPaths(wf), /server change must trigger accessibility/);
  }
});
