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
import { branchMatchesFilters, loadWorkflow, workflowPath } from "./_workflow-yaml.js";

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
  assert.equal("push" in wf.on, false, "accessibility checks run before merge on PRs");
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

function validatePythonServer(workflow) {
  const step = workflow.jobs.accessibility.steps.find((s) => s.name === "Serve docs and run accessibility checks");
  const lines = step.run.replace(/\\\r?\n/g, " ").split("\n").map((line) => line.trim().split(/\s+/));
  assert.ok(lines.some((tokens) => tokens.slice(0, 4).join(" ") === "python3 -B helpers/server.py 8080"));
}

test("accessibility uses the confined Python server", () => {
  const workflow = loadWorkflow(WORKFLOW);
  validatePythonServer(workflow);
  for (const command of ["", "python3 -m http.server 8080 --directory docs &", "deno run helpers/server.ts 8080 &"]) {
    const invalid = structuredClone(workflow);
    invalid.jobs.accessibility.steps.find((s) => s.name === "Serve docs and run accessibility checks").run = command;
    assert.throws(() => validatePythonServer(invalid), assert.AssertionError);
  }
  const wrapped = structuredClone(workflow);
  wrapped.jobs.accessibility.steps.find((s) => s.name === "Serve docs and run accessibility checks").run =
    "python3 \\\n -B helpers/server.py 8080 &";
  validatePythonServer(wrapped);
});
