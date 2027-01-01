// Structural tests for the PWA version-bump guard job in ci.yml (issue #65).
//
// These parse ci.yml into a JavaScript object (via _workflow-yaml.js) and
// assert on the job's structured fields — they survive benign reformatting
// but fail loudly if the guard job is dropped, stops running on PRs, or
// loses its full-history checkout (which the diff against the base depends
// on).
//
// Australian English: behaviour, colour, organisation.

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { loadWorkflow } from "./_workflow-yaml.js";

const WORKFLOW = "ci.yml";
const JOB = "version-guard";

test("ci workflow defines the PWA version-bump guard job", () => {
  const wf = loadWorkflow(WORKFLOW);
  assert.ok(wf.jobs[JOB], `expected a '${JOB}' job in ci.yml`);
});

test("version-guard job runs only on pull_request events", () => {
  const wf = loadWorkflow(WORKFLOW);
  const job = wf.jobs[JOB];
  assert.match(
    String(job.if),
    /github\.event_name == 'pull_request'/,
    "version-guard must gate on pull_request events",
  );
});

test("version-guard checks out full history for diffing the base", () => {
  const wf = loadWorkflow(WORKFLOW);
  const checkout = wf.jobs[JOB].steps.find(
    (s) => typeof s.uses === "string" && s.uses.startsWith("actions/checkout@"),
  );
  assert.ok(checkout, "version-guard must have a checkout step");
  assert.equal(
    String(checkout.with["fetch-depth"]),
    "0",
    "checkout must use fetch-depth: 0 so the PR base ref is available",
  );
});

test("version-guard invokes the check-version-bump script with the base SHA", () => {
  const wf = loadWorkflow(WORKFLOW);
  const step = wf.jobs[JOB].steps.find(
    (s) => typeof s.run === "string" && s.run.includes("check-version-bump.py"),
  );
  assert.ok(step, "version-guard must run scripts/check-version-bump.py");
  assert.equal(step.env.PR_BASE_SHA, "${{ github.event.pull_request.base.sha }}");
  assert.match(
    step.run,
    /"\$PR_BASE_SHA"/,
    "the guard must be diffed against the PR base SHA",
  );
});

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "version-guard-"));
  t.after(() => fs.rmSync(root, { recursive: true }));
  fs.mkdirSync(path.join(root, "docs"));
  fs.mkdirSync(path.join(root, "helpers"));
  fs.mkdirSync(path.join(root, "scripts"));
  for (const name of ["helpers/version_check.py", "scripts/check-version-bump.py"]) {
    fs.copyFileSync(name, path.join(root, name));
  }
  function git(...args) {
    const result = spawnSync("git", args, {
      cwd: root, encoding: "utf8", timeout: 10000, stdio: ["ignore", "pipe", "pipe"],
    });
    assert.equal(result.status, 0, result.error?.message ?? result.stderr);
    return result.stdout.trim();
  }
  function writeShell(version) {
    const files = {
      "index.js": `const VERSION = "${version}";`,
      "index.html": `<script src="index.js?v=${version}"></script><span id="version">${version}</span>`,
      "sw.js": `const CACHE = "grq-fx-v${version}";`,
      "sw-register.js": `register("sw.js?v=${version}");`,
      "styles.css": "body {}",
      "safe-html.js": "// Safe DOM builders\n",
    };
    for (const [name, content] of Object.entries(files)) {
      fs.writeFileSync(path.join(root, "docs", name), content);
    }
  }
  function commit() {
    git("add", "docs");
    git("-c", "user.name=Test", "-c", "user.email=test@example.invalid", "commit", "-m", "fixture");
  }
  git("init", "--quiet");
  writeShell("9.9.9");
  commit();
  const base = git("rev-parse", "HEAD");
  return {
    root, git, writeShell, commit,
    run(baseRef = base) {
      const step = loadWorkflow(WORKFLOW).jobs[JOB].steps.find(
        (s) => s.name === "Check PWA version bump",
      );
      // Run the real workflow command with GitHub's base-SHA value supplied.
      return spawnSync("bash", ["-euo", "pipefail", "-c", step.run], {
        cwd: root, env: { PR_BASE_SHA: baseRef }, encoding: "utf8", timeout: 10000,
        stdio: ["ignore", "pipe", "pipe"],
      });
    },
  };
}

test("workflow command refuses an app-shell change without a bump", (t) => {
  const repo = fixture(t);
  fs.appendFileSync(path.join(repo.root, "docs/styles.css"), "\nbody { margin: 0; }");
  repo.commit();
  const result = repo.run();
  assert.equal(result.status, 1, result.error?.message ?? result.stderr);
  assert.match(result.stderr, /App-shell files changed but the PWA version is still 9\.9\.9/);
  assert.match(result.stderr, /docs\/styles\.css/);
});

test("workflow command accepts a consistent app-shell bump", (t) => {
  const repo = fixture(t);
  repo.writeShell("9.9.10");
  repo.commit();
  const result = repo.run();
  assert.equal(result.status, 0, result.error?.message ?? result.stderr);
  assert.match(result.stdout, /version bumped from 9\.9\.9 to 9\.9\.10/);
});

test("workflow command requires a bump for a safe-html.js-only change", (t) => {
  const repo = fixture(t);
  fs.appendFileSync(path.join(repo.root, "docs/safe-html.js"), "// Updated builders\n");
  repo.commit();
  const result = repo.run();
  assert.equal(result.status, 1, result.error?.message ?? result.stderr);
  assert.match(result.stderr, /App-shell files changed but the PWA version is still 9\.9\.9/);
  assert.match(result.stderr, /docs\/safe-html\.js/);

  repo.writeShell("9.9.10");
  repo.commit();
  const bumped = repo.run();
  assert.equal(bumped.status, 0, bumped.error?.message ?? bumped.stderr);
  assert.match(bumped.stdout, /version bumped from 9\.9\.9 to 9\.9\.10/);
});

test("workflow command refuses inconsistent version references", (t) => {
  const repo = fixture(t);
  fs.writeFileSync(path.join(repo.root, "docs/index.js"), 'const VERSION = "9.9.10";');
  repo.commit();
  const result = repo.run();
  assert.equal(result.status, 1, result.error?.message ?? result.stderr);
  assert.match(result.stderr, /Inconsistent version references/);
  assert.match(result.stderr, /docs\/index.html index.js\?v=: 9\.9\.9 \(expected 9\.9\.10\)/);
});

test("workflow command refuses an unavailable diff", (t) => {
  const repo = fixture(t);
  const result = repo.run("missing-base");
  assert.equal(result.status, 1, result.error?.message ?? result.stderr);
  assert.match(result.stderr, /Could not diff against 'missing-base'/);
  assert.match(result.stderr, /ambiguous argument.*missing-base/);
  assert.equal(repo.run().status, 0);
});

test("workflow command refuses an empty base or a git option as the base", (t) => {
  const repo = fixture(t);
  for (const base of ["", "--output=guard-output"]) {
    const result = repo.run(base);
    assert.equal(result.status, 1, result.error?.message ?? result.stderr);
    assert.match(result.stderr, /Invalid base ref: expected a non-empty ref, not a git option/);
  }
  assert.equal(fs.existsSync(path.join(repo.root, "guard-output...HEAD")), false);
  assert.equal(repo.run().status, 0);
});

test("workflow command exempts changes outside the app shell", (t) => {
  const repo = fixture(t);
  fs.writeFileSync(path.join(repo.root, "docs/index.json"), '{"entries":{}}');
  repo.commit();
  const result = repo.run();
  assert.equal(result.status, 0, result.error?.message ?? result.stderr);
  assert.match(result.stdout, /No app-shell files changed; a version bump is not required/);
});
