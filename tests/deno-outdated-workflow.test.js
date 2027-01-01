// Regression tests for the Deno Dependency Updates workflow (issue #61,
// reworked for issue #202).
//
// Australian English: behaviour, organisation. These tests parse the
// workflow YAML into a JavaScript object and assert on its structured
// fields so a reformat cannot break the gate while a real regression
// (an unpinned action, a missing `deno outdated` step, a wrong cron, a
// job that can both mint and run dependency tooling) still trips them.
//
// Issue #202: neither job's own token can write. The outdated job hands a
// patch to the propose job, which mints a short-lived GitHub App token and
// is the only job that opens the pull request. The shared ACTIONS_PUSH
// secret and the GITHUB_TOKEN fallback are gone.

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { execFileSync } from "node:child_process";
import {
  branchMatchesFilters,
  collectActionRefs,
  loadWorkflow,
  workflowPath,
} from "./_workflow-yaml.js";

const WORKFLOW = "deno-outdated.yml";
const SHA_RE = /^[0-9a-f]{40}$/;
const JOBS = ["outdated", "propose"];
const PATCH_FILE = "dependency-update.patch";

// Fetch a job and fail with a readable message when it is missing.
function job(wf, id) {
  const found = wf.jobs?.[id];
  assert.ok(found, `expected a job named ${id}`);
  return found;
}

function stepUsing(steps, prefix) {
  return steps.find(
    (s) => typeof s?.uses === "string" && s.uses.startsWith(prefix),
  );
}

// The scripts run with a scrubbed environment, so nothing inherited
// (GIT_DIR and the like) can leak into them. PATH is the only inherited value.
function scriptEnv(home, runnerTemp, outputFile) {
  return {
    PATH: process.env.PATH,
    HOME: home,
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
    RUNNER_TEMP: runnerTemp,
    GITHUB_OUTPUT: outputFile,
  };
}

function git(cwd, args, env) {
  execFileSync("git", args, { cwd, env, stdio: ["ignore", "pipe", "pipe"] });
}

function runScript(script, cwd, env) {
  execFileSync("bash", ["-e", "-c", script], {
    cwd,
    env,
    stdio: ["ignore", "pipe", "pipe"],
  });
}

// Fixture content for the save and apply tests below. Two versions of each
// file so the update is a real change.
const BASE_JSON = '{\n  "imports": { "@std/path": "jsr:@std/path@^1.0.0" }\n}\n';
const UPDATED_JSON = '{\n  "imports": { "@std/path": "jsr:@std/path@^1.1.0" }\n}\n';
const BASE_LOCK = '{\n  "version": "4",\n  "packages": {}\n}\n';
const UPDATED_LOCK = '{\n  "version": "4",\n  "packages": { "jsr:@std/path@1.1.0": {} }\n}\n';

// A repository with one commit holding `files`.
function makeRepo(dir, env, files) {
  fs.mkdirSync(dir, { recursive: true });
  git(dir, ["init", "-q"], env);
  for (const [name, text] of Object.entries(files)) {
    fs.writeFileSync(path.join(dir, name), text);
  }
  git(dir, ["add", "--all"], env);
  git(
    dir,
    [
      "-c", "user.name=Workflow Test",
      "-c", "user.email=workflow-test@example.invalid",
      "commit", "-q", "-m", "base",
    ],
    env,
  );
}

test("deno-outdated workflow file exists", () => {
  assert.ok(
    fs.existsSync(workflowPath(WORKFLOW)),
    `Expected workflow at ${workflowPath(WORKFLOW)}`,
  );
});

test("workflow declares the expected name and triggers", () => {
  const wf = loadWorkflow(WORKFLOW);
  assert.equal(wf.name, "Deno Dependency Updates");
  assert.ok(wf.on, "workflow must declare an `on:` block");
  assert.ok(
    "schedule" in wf.on,
    "workflow must run on a cron schedule",
  );
  assert.ok(
    "workflow_dispatch" in wf.on,
    "workflow must also be manually dispatchable",
  );
  // schedule is a list of { cron: "..." } entries.
  assert.ok(
    Array.isArray(wf.on.schedule) && wf.on.schedule.length > 0,
    "schedule must be a non-empty list",
  );
  const cron = wf.on.schedule[0].cron;
  assert.equal(
    cron,
    "0 6 * * 1",
    `expected weekly Monday 06:00 cron, saw '${cron}'`,
  );
});

test("every action in the workflow is pinned to a commit SHA", () => {
  const wf = loadWorkflow(WORKFLOW);
  const refs = collectActionRefs(wf);
  const required = [
    "actions/checkout",
    "denoland/setup-deno",
    "actions/upload-artifact",
    "actions/download-artifact",
    "actions/create-github-app-token",
    "peter-evans/create-pull-request",
  ];
  for (const action of required) {
    assert.ok(
      refs.some((r) => r.action === action),
      `expected a step that uses ${action}`,
    );
  }
  for (const { action, ref } of refs) {
    assert.match(
      ref,
      SHA_RE,
      `${action} must be pinned to a 40-character commit SHA (saw '${ref}')`,
    );
  }
});

test("workflow reads the Deno version from .deno-version", () => {
  const wf = loadWorkflow(WORKFLOW);
  const step = wf.jobs.outdated.steps.find(
    (s) => typeof s.uses === "string" &&
      s.uses.startsWith("denoland/setup-deno@"),
  );
  assert.ok(step.with, "setup-deno step must declare a `with:` block");
  assert.equal(step.with["deno-version-file"], ".deno-version");
  assert.ok(!("deno-version" in step.with), "setup-deno must not set deno-version");
});

test("workflow runs `deno outdated --update --latest`", () => {
  const wf = loadWorkflow(WORKFLOW);
  const runs = wf.jobs.outdated.steps
    .map((s) => s.run)
    .filter((r) => typeof r === "string");
  assert.ok(
    runs.some((r) => /\bdeno outdated\b/.test(r) &&
      /--update\b/.test(r) && /--latest\b/.test(r)),
    "expected a `deno outdated --update --latest` step",
  );
});

test("the create-pull-request step opens the PR with the minted App token", () => {
  const wf = loadWorkflow(WORKFLOW);
  const step = stepUsing(
    job(wf, "propose").steps,
    "peter-evans/create-pull-request@",
  );
  assert.ok(step, "propose must use peter-evans/create-pull-request");
  assert.ok(step.with, "create-pull-request step must declare a `with:` block");
  // No shared secret and no GITHUB_TOKEN fallback: the token is the one the
  // mint step produced in this same job.
  assert.equal(
    step.with.token,
    "${{ steps.app-token.outputs.token }}",
    `token must be the App token minted in this job (saw '${step.with.token}')`,
  );
  assert.equal(step.with.branch, "chore/deno-outdated");
  assert.ok(
    typeof step.with["commit-message"] === "string" &&
      step.with["commit-message"].length > 0,
    "create-pull-request must set a commit-message",
  );
  assert.ok(
    typeof step.with.title === "string" && step.with.title.length > 0,
    "create-pull-request must set a PR title",
  );
});

test("neither job's own token can write", () => {
  const wf = loadWorkflow(WORKFLOW);
  const effective = (id) => job(wf, id).permissions ?? wf.permissions;
  assert.deepEqual(
    effective("outdated"),
    { contents: "read" },
    "outdated runs the dependency tooling, so it may only read",
  );
  assert.deepEqual(
    effective("propose"),
    { contents: "read", "id-token": "write" },
    "propose may mint a token (id-token) but must not write the repository itself",
  );
});

test("both jobs run on ubuntu-latest with a bounded timeout", () => {
  const wf = loadWorkflow(WORKFLOW);
  for (const id of JOBS) {
    const j = job(wf, id);
    assert.equal(j["runs-on"], "ubuntu-latest", `${id} must run on ubuntu-latest`);
    assert.ok(
      typeof j["timeout-minutes"] === "number" &&
        j["timeout-minutes"] > 0 &&
        j["timeout-minutes"] <= 30,
      `${id}: timeout-minutes must be a small positive number (saw ${j["timeout-minutes"]})`,
    );
  }
});

test("neither job waits for an approval", () => {
  const wf = loadWorkflow(WORKFLOW);
  for (const id of JOBS) {
    assert.equal(
      job(wf, id).environment,
      undefined,
      `${id} must not declare an environment (an approval gate would stall the run)`,
    );
  }
});

test("the pull request is proposed automatically, and only from the default branch", () => {
  const wf = loadWorkflow(WORKFLOW);
  const propose = job(wf, "propose");
  // A scheduled run always runs on the default branch, so the branch check
  // only matters for manual dispatch.
  const cases = [
    { name: "schedule with a change", event: "schedule", ref: "Develop", changed: "true", expected: true },
    { name: "schedule without a change", event: "schedule", ref: "Develop", changed: "", expected: false },
    { name: "manual run on the default branch", event: "workflow_dispatch", ref: "Develop", changed: "true", expected: true },
    { name: "manual run on another branch", event: "workflow_dispatch", ref: "feature/x", changed: "true", expected: false },
  ];
  for (const c of cases) {
    const result = vm.runInNewContext(propose.if, {
      needs: { outdated: { outputs: { changed: c.changed } } },
      github: {
        event_name: c.event,
        ref_name: c.ref,
        event: { repository: { default_branch: "Develop" } },
      },
    });
    assert.equal(result, c.expected, `propose.if: ${c.name}`);
  }
  assert.equal(propose.needs, "outdated", "propose must wait for the outdated job");
  const outdated = job(wf, "outdated");
  assert.equal(
    outdated.outputs?.changed,
    "${{ steps.patch.outputs.changed }}",
    "outdated must hand its change flag to propose",
  );
  assert.ok(
    outdated.steps.some((s) => s.id === "patch"),
    "outdated must have a step with id `patch` that sets the flag",
  );
});

test("only the patch crosses to the job that can mint", () => {
  const wf = loadWorkflow(WORKFLOW);
  const outdatedSteps = job(wf, "outdated").steps;
  const proposeSteps = job(wf, "propose").steps;
  const runs = proposeSteps
    .map((s) => s.run)
    .filter((r) => typeof r === "string");
  assert.deepEqual(runs, [
    'git apply --binary "$RUNNER_TEMP/dependency-update.patch"',
  ]);
  const upload = stepUsing(outdatedSteps, "actions/upload-artifact@");
  const download = stepUsing(proposeSteps, "actions/download-artifact@");
  assert.ok(upload?.with, "outdated must upload the patch as an artifact");
  assert.ok(download?.with, "propose must download the patch artifact");
  assert.equal(
    download.with.name,
    upload.with.name,
    "download must fetch the artifact the upload created",
  );
  assert.equal(
    upload.with.path,
    "${{ runner.temp }}/dependency-update.patch",
  );
  assert.equal(download.with.path, "${{ runner.temp }}");
  for (const id of JOBS) {
    const checkout = stepUsing(job(wf, id).steps, "actions/checkout@");
    assert.ok(checkout, `${id} must check out the repository`);
    assert.equal(
      checkout.with?.["persist-credentials"],
      false,
      `${id}: checkout must not leave a credential in .git/config`,
    );
  }
});

test("the save step and the apply step carry a dependency update across jobs", () => {
  const wf = loadWorkflow(WORKFLOW);
  const saveScript = job(wf, "outdated").steps.find((s) => s.id === "patch")?.run;
  const applyScript = job(wf, "propose").steps.find(
    (s) => typeof s.run === "string",
  )?.run;
  assert.equal(typeof saveScript, "string", "the `patch` step must have a run script");
  assert.equal(typeof applyScript, "string", "propose must have an apply run script");

  const base = { "deno.json": BASE_JSON, "deno.lock": BASE_LOCK };
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "deno-outdated-"));
  try {
    const home = path.join(root, "home");
    const runnerTemp = path.join(root, "runner-temp");
    const source = path.join(root, "source");
    const clone = path.join(root, "clone");
    const outputFile = path.join(root, "github-output");
    fs.mkdirSync(home);
    fs.mkdirSync(runnerTemp);
    fs.writeFileSync(outputFile, "");
    const env = scriptEnv(home, runnerTemp, outputFile);

    makeRepo(source, env, base);
    git(root, ["clone", "-q", source, clone], env);

    fs.writeFileSync(path.join(source, "deno.json"), UPDATED_JSON);
    fs.writeFileSync(path.join(source, "deno.lock"), UPDATED_LOCK);
    runScript(saveScript, source, env);
    assert.equal(fs.readFileSync(outputFile, "utf8"), "changed=true\n");

    runScript(applyScript, clone, env);
    assert.equal(fs.readFileSync(path.join(clone, "deno.json"), "utf8"), UPDATED_JSON);
    assert.equal(fs.readFileSync(path.join(clone, "deno.lock"), "utf8"), UPDATED_LOCK);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("the save step reports no change and leaves an empty patch when nothing moved", () => {
  const wf = loadWorkflow(WORKFLOW);
  const saveScript = job(wf, "outdated").steps.find((s) => s.id === "patch")?.run;
  assert.equal(typeof saveScript, "string", "the `patch` step must have a run script");

  const root = fs.mkdtempSync(path.join(os.tmpdir(), "deno-outdated-"));
  try {
    const home = path.join(root, "home");
    const runnerTemp = path.join(root, "runner-temp");
    const source = path.join(root, "source");
    const outputFile = path.join(root, "github-output");
    fs.mkdirSync(home);
    fs.mkdirSync(runnerTemp);
    fs.writeFileSync(outputFile, "");
    const env = scriptEnv(home, runnerTemp, outputFile);

    makeRepo(source, env, { "deno.json": BASE_JSON, "deno.lock": BASE_LOCK });
    runScript(saveScript, source, env);
    assert.equal(fs.readFileSync(outputFile, "utf8"), "");
    assert.equal(fs.statSync(path.join(runnerTemp, PATCH_FILE)).size, 0);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("the App's pull request starts the normal checks", () => {
  // A pull request opened with GITHUB_TOKEN does not start other workflows,
  // so the checks must be declared on pull_request for the App's PR to run them.
  const files = [
    "ci.yml",
    "deno-quality.yml",
    "deno-audit.yml",
    "dependency-review.yml",
    "semgrep.yml",
    "gitleaks.yml",
  ];
  for (const file of files) {
    const wf = loadWorkflow(file);
    assert.ok(wf.on?.pull_request, `${file} must run on pull_request`);
    assert.ok(
      branchMatchesFilters(wf.on.pull_request.branches, "Develop"),
      `${file} must run on pull requests into Develop`,
    );
  }
});

