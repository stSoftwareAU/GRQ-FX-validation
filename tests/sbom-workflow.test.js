// Regression tests for the SBOM workflow (issue #111, SCR-SBOM).
//
// The dashboard is a continuously-deployed PWA, but nothing produced a
// Software Bill of Materials describing what is shipped to the live
// GitHub Pages instance. sbom.yml regenerates a CycloneDX SBOM from the
// locked Deno tree and the CDN libraries in docs/, then uploads it as a
// build artefact. These tests parse the workflow YAML into a JavaScript
// object and assert on its structured fields so a reformat cannot break
// the gate while a real regression (an unpinned action, a missing
// generate or upload step, a dropped trigger) still trips them.
//
// Australian English: behaviour, organisation, artefact.

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import {
  branchMatchesFilters,
  loadWorkflow,
  parseYaml,
  workflowPath,
} from "./_workflow-yaml.js";

const WORKFLOW = "sbom.yml";
const SHA_RE = /^[0-9a-f]{40}$/;

test("sbom workflow file exists", () => {
  assert.ok(
    fs.existsSync(workflowPath(WORKFLOW)),
    `Expected workflow at ${workflowPath(WORKFLOW)}`,
  );
});

test("workflow declares the expected name", () => {
  const wf = loadWorkflow(WORKFLOW);
  assert.equal(wf.name, "SBOM");
});

test("workflow runs on push, pull_request, a weekly schedule and manual dispatch", () => {
  const wf = loadWorkflow(WORKFLOW);
  assert.ok(wf.on, "workflow must declare an `on:` block");

  assert.ok("push" in wf.on, "workflow must run on push so each deploy is inventoried");
  assert.ok(
    "pull_request" in wf.on,
    "workflow must run on pull_request so the SBOM stays current",
  );

  assert.ok("schedule" in wf.on, "workflow must run on a cron schedule");
  assert.ok(
    Array.isArray(wf.on.schedule) && wf.on.schedule.length > 0,
    "schedule must be a non-empty list",
  );
  const cron = wf.on.schedule[0].cron;
  assert.ok(typeof cron === "string", "schedule entry must declare a cron");
  const fields = cron.trim().split(/\s+/);
  assert.equal(fields.length, 5, `cron must have five fields (saw '${cron}')`);
  assert.notEqual(
    fields[4],
    "*",
    `cron must pin a weekday for a weekly cadence (saw '${cron}')`,
  );

  assert.ok(
    "workflow_dispatch" in wf.on,
    "workflow must also be manually dispatchable",
  );
});

for (const [branch, expected] of [
  ["Develop", true],
  ["main", false],
  ["develop", false],
  ["feature/sbom", false],
  ["milestone/sbom", false],
]) {
  test(`workflow push filter ${expected ? "accepts" : "rejects"} ${branch}`, () => {
    const wf = loadWorkflow(WORKFLOW);
    assert.equal(branchMatchesFilters(wf.on.push.branches, branch), expected);
  });
}

test("workflow keeps pull requests into Develop and milestone branches", () => {
  const wf = loadWorkflow(WORKFLOW);
  for (const branch of ["Develop", "milestone/sbom"]) {
    assert.equal(branchMatchesFilters(wf.on.pull_request.branches, branch), true);
  }
});

test("workflow uses pinned commit SHAs for every third-party action", () => {
  const wf = loadWorkflow(WORKFLOW);
  const steps = wf.jobs.sbom.steps;
  const required = [
    "actions/checkout",
    "actions/upload-artifact",
  ];
  for (const action of required) {
    const step = steps.find(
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

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "sbom-workflow-"));
  t.after(() => fs.rmSync(root, { recursive: true }));
  for (const dir of ["scripts", "helpers", "docs"]) fs.mkdirSync(path.join(root, dir));
  for (const file of ["scripts/gen-sbom.py", "helpers/version_check.py"]) {
    fs.copyFileSync(file, path.join(root, file));
  }
  fs.writeFileSync(path.join(root, "deno.lock"), JSON.stringify({remote: {
    "https://deno.land/x/widget@1.2.3/a.ts": "a",
    "https://deno.land/x/widget@1.2.3/b.ts": "b",
  }}));
  fs.writeFileSync(path.join(root, "docs/index.js"), 'const VERSION = "9.9.8";');
  fs.writeFileSync(path.join(root, "docs/index.html"),
    '<script src="https://cdn.jsdelivr.net/npm/widget@2.0.0/a.js" integrity="sha256-YWJj"></script>');
  fs.writeFileSync(path.join(root, "docs/sw.js"), '"https://cdn.jsdelivr.net/npm/widget@2.0.0/a.js"');
  return root;
}

function generate(wf, root) {
  const step = wf.jobs.sbom.steps.find((s) => s.name === "Generate SBOM");
  assert.equal(typeof step?.run, "string", "missing Generate SBOM command");
  return spawnSync("bash", ["-euo", "pipefail", "-c", step.run], {
    cwd: root, encoding: "utf8", timeout: 10000, stdio: ["ignore", "pipe", "pipe"],
  });
}

function assertGenerated(wf, root) {
  const result = generate(wf, root);
  assert.equal(result.status, 0, result.error?.message ?? result.stderr);
  const sbom = JSON.parse(fs.readFileSync(path.join(root, "sbom.cdx.json"), "utf8"));
  assert.equal(sbom.metadata.component.version, "9.9.8");
  assert.deepEqual(sbom.components, [
    {type: "library", name: "deno.land/x/widget", version: "1.2.3",
      "bom-ref": "deno.land/x/widget@1.2.3",
      externalReferences: [{type: "distribution", url: "https://deno.land/x/widget@1.2.3/"}]},
    {type: "library", name: "widget", version: "2.0.0", purl: "pkg:npm/widget@2.0.0",
      "bom-ref": "pkg:npm/widget@2.0.0", hashes: [{alg: "SHA-256", content: "616263"}]},
  ]);
}

test("workflow generates the SBOM using Python without a Deno setup", (t) => {
  const wf = loadWorkflow(WORKFLOW);
  assert.equal(wf.jobs.sbom.steps.some((s) => s.uses?.startsWith("denoland/setup-deno@")), false);
  assertGenerated(wf, fixture(t));
});

test("workflow command works in a literal block with intervening comments", (t) => {
  const wf = parseYaml(`jobs:
  sbom:
    steps:
      # Generation uses the standard library.
      # Comments and layout do not change execution.
      - name: Generate SBOM
        run: |
          set -euo pipefail
          python3 -B scripts/gen-sbom.py < /dev/null
`);
  assertGenerated(wf, fixture(t));
});

test("workflow generation rejects retired, commented, missing or unsuccessful wiring", (t) => {
  for (const command of [
    "python3 -B scripts/gen-sbom.ts", "# python3 -B scripts/gen-sbom.py", "echo scripts/gen-sbom.py", "exit 1",
  ]) {
    const wf = loadWorkflow(WORKFLOW);
    wf.jobs.sbom.steps.find((s) => s.name === "Generate SBOM").run = command;
    assert.throws(() => assertGenerated(wf, fixture(t)));
  }
  const wf = loadWorkflow(WORKFLOW);
  wf.jobs.sbom.steps = wf.jobs.sbom.steps.filter((s) => s.name !== "Generate SBOM");
  assert.throws(() => assertGenerated(wf, fixture(t)), /missing Generate SBOM command/);
});

test("workflow fails visibly on input, JSON and output errors", (t) => {
  for (const file of ["deno.lock", "docs/index.html", "docs/sw.js", "docs/index.js"]) {
    const root = fixture(t);
    fs.unlinkSync(path.join(root, file));
    const result = generate(loadWorkflow(WORKFLOW), root);
    assert.equal(result.status, 1);
    assert.ok(result.stderr.includes("[gen-sbom] Failed:"));
    assert.ok(result.stderr.includes(file));
    assert.equal(fs.existsSync(path.join(root, "sbom.cdx.json")), false);
  }
  for (const text of ["{broken", "[]", '{"remote": []}']) {
    const root = fixture(t);
    fs.writeFileSync(path.join(root, "deno.lock"), text);
    const result = generate(loadWorkflow(WORKFLOW), root);
    assert.equal(result.status, 1);
    assert.ok(result.stderr.includes("[gen-sbom] Failed:"));
    assert.equal(fs.existsSync(path.join(root, "sbom.cdx.json")), false);
  }
  const root = fixture(t);
  fs.mkdirSync(path.join(root, "sbom.cdx.json"));
  const result = generate(loadWorkflow(WORKFLOW), root);
  assert.equal(result.status, 1);
  assert.ok(result.stderr.includes("Is a directory"));
  assertGenerated(loadWorkflow(WORKFLOW), fixture(t));
});

test("workflow uploads the generated SBOM artefact", () => {
  const wf = loadWorkflow(WORKFLOW);
  const upload = wf.jobs.sbom.steps.find(
    (s) => typeof s.uses === "string" &&
      s.uses.startsWith("actions/upload-artifact@"),
  );
  assert.ok(upload, "expected an actions/upload-artifact step");
  assert.ok(upload.with, "upload step must declare a `with:` block");
  assert.equal(
    upload.with.path,
    "sbom.cdx.json",
    "upload step must publish the generated sbom.cdx.json",
  );
});

test("workflow grants read-only contents and no write scopes", () => {
  const wf = loadWorkflow(WORKFLOW);
  const top = wf.permissions ?? {};
  const job = wf.jobs.sbom.permissions ?? {};
  const contents = job.contents ?? top.contents;
  assert.equal(
    contents,
    "read",
    "generating and uploading an artefact only reads the tree",
  );
  for (const scope of Object.values({ ...top, ...job })) {
    assert.notEqual(
      scope,
      "write",
      "the SBOM workflow must not request any write scope",
    );
  }
});

// Issue #129: actions/checkout writes GITHUB_TOKEN into .git/config as an
// auth header by default, where any later step in the job — a compromised
// dependency, an injected script — can read it and act as the token. The
// sbom job only reads the checked-out tree (it runs scripts/gen-sbom.py and
// uploads the result as an artefact); it never pushes back to the repository
// and fetches no private submodules, so the credential must not reach disk.
test("sbom job checkout does not persist the workflow token (issue #129)", () => {
  const wf = loadWorkflow(WORKFLOW);
  const checkouts = (wf.jobs.sbom.steps ?? []).filter(
    (s) => typeof s?.uses === "string" &&
      s.uses.startsWith("actions/checkout@"),
  );
  assert.ok(
    checkouts.length > 0,
    "expected an actions/checkout step in sbom",
  );
  for (const step of checkouts) {
    assert.equal(
      step.with?.["persist-credentials"],
      false,
      "sbom job actions/checkout must set persist-credentials: false",
    );
  }
});

test("workflow runs on ubuntu-latest with a bounded timeout", () => {
  const wf = loadWorkflow(WORKFLOW);
  const job = wf.jobs.sbom;
  assert.equal(job["runs-on"], "ubuntu-latest");
  assert.ok(
    typeof job["timeout-minutes"] === "number" &&
      job["timeout-minutes"] > 0 &&
      job["timeout-minutes"] <= 30,
    `timeout-minutes must be a small positive number (saw ${job["timeout-minutes"]})`,
  );
});

test("workflow cancels superseded runs via a concurrency group", () => {
  const wf = loadWorkflow(WORKFLOW);
  assert.ok(wf.concurrency, "workflow must declare a concurrency block");
  assert.ok(
    typeof wf.concurrency.group === "string" &&
      wf.concurrency.group.length > 0,
    "concurrency must define a group",
  );
  assert.equal(wf.concurrency["cancel-in-progress"], true);
});
