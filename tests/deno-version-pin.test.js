// Every CI job installs the one Deno release named in `.deno-version`, the
// same file the hosts read, so CI and hosts cannot drift apart and moving to
// a new Deno is a one-line change (Deno migration phase 0, "freeze").
//
// Australian English: behaviour.

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { loadWorkflow } from "./_workflow-yaml.js";

const REPO_ROOT = path.resolve(process.cwd());
const WORKFLOW_DIR = path.join(REPO_ROOT, ".github", "workflows");
const VERSION_FILE = ".deno-version";

// Every setup-deno step across every workflow, with whether an
// actions/checkout step ran earlier in the same job.
function setupDenoSteps() {
  const found = [];
  const files = fs.readdirSync(WORKFLOW_DIR)
    .filter((name) => /\.ya?ml$/.test(name))
    .sort();
  for (const file of files) {
    const wf = loadWorkflow(file);
    for (const [job, body] of Object.entries(wf.jobs ?? {})) {
      let checkedOut = false;
      for (const step of body?.steps ?? []) {
        const uses = typeof step?.uses === "string" ? step.uses : "";
        if (uses.startsWith("actions/checkout@")) checkedOut = true;
        if (uses.startsWith("denoland/setup-deno@")) {
          found.push({ file, job, step, checkedOutBefore: checkedOut });
        }
      }
    }
  }
  return found;
}

test(".deno-version holds one exact Deno 2.9.x release", () => {
  const text = fs.readFileSync(path.join(REPO_ROOT, VERSION_FILE), "utf8");
  assert.match(text, /^2\.9\.\d+\n$/, `${VERSION_FILE} must hold one 2.9.x`);
});

test("workflows install Deno via denoland/setup-deno", () => {
  assert.ok(setupDenoSteps().length > 0, "expected a setup-deno step");
});

test("every setup-deno step reads .deno-version, never deno-version", () => {
  for (const { file, job, step } of setupDenoSteps()) {
    const inputs = step.with ?? {};
    assert.equal(
      inputs["deno-version-file"],
      VERSION_FILE,
      `${file} job ${job}: setup-deno must use deno-version-file`,
    );
    assert.ok(
      !("deno-version" in inputs),
      `${file} job ${job}: setup-deno must not set deno-version`,
    );
  }
});

test("every setup-deno step runs after the repo is checked out", () => {
  // deno-version-file is read from the workspace, so it only exists once
  // actions/checkout has run earlier in the same job.
  for (const { file, job, checkedOutBefore } of setupDenoSteps()) {
    assert.ok(
      checkedOutBefore,
      `${file} job ${job}: actions/checkout must run before setup-deno`,
    );
  }
});
