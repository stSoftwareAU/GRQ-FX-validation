// Every actions/setup-node step must select an exact, patched Node.js
// release, and the next step must assert that release is what runs
// (issue #181).
//
// A floating selector ("22", "lts/*") installs whatever release the
// runner resolves, which can be one with known vulnerabilities.

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { loadWorkflow, parseYaml, workflowPath } from "./_workflow-yaml.js";

// Lowest patched release per line, from the December 2026 advisories:
// https://nodejs.org/en/blog/vulnerability/december-2026-security-releases
// https://nodejs.org/en/blog/vulnerability/december-2026-json-parse-vulnerability
const PATCHED_FLOORS = {
  22: [22, 24, 0],
  24: [24, 24, 0],
  26: [26, 15, 1],
};

function isAtLeast(version, floor) {
  for (let i = 0; i < floor.length; i++) {
    if (version[i] !== floor[i]) return version[i] > floor[i];
  }
  return true;
}

// Return one message per setup-node step that is not pinned to an exact
// patched release and asserted by the step directly after it.
function nodePinProblems(workflow, name) {
  const problems = [];
  let found = 0;
  for (const [jobName, job] of Object.entries(workflow.jobs ?? {})) {
    const steps = job.steps ?? [];
    steps.forEach((step, i) => {
      if (!String(step.uses ?? "").startsWith("actions/setup-node@")) return;
      found++;
      const where = `${name} job '${jobName}'`;
      const version = String(step.with?.["node-version"] ?? "");
      if (!/^\d+\.\d+\.\d+$/.test(version)) {
        problems.push(`${where}: node-version '${version}' is not an exact release`);
        return;
      }
      const parts = version.split(".").map(Number);
      const floor = PATCHED_FLOORS[parts[0]];
      if (!floor) {
        problems.push(`${where}: no patched floor recorded for Node ${parts[0]}`);
      } else if (!isAtLeast(parts, floor)) {
        problems.push(`${where}: Node ${version} is below the patched ${floor.join(".")}`);
      }
      const next = steps[i + 1];
      const expected = `test "$(node --version)" = "v${version}"`;
      if (next?.run !== expected || next.if || next["continue-on-error"]) {
        problems.push(`${where}: the step after setup-node must always run: ${expected}`);
      }
    });
  }
  return { found, problems };
}

function sample(version, after) {
  return parseYaml([
    "jobs:",
    "  build:",
    "    steps:",
    "      - uses: actions/setup-node@48b55a011bda9f5d6aeb4c2d9c7362e8dae4041e",
    "        with:",
    `          node-version: "${version}"`,
    ...after,
  ].join("\n"));
}

function assertion(version) {
  return ["      - name: Assert", `        run: test "$(node --version)" = "v${version}"`];
}

test("every setup-node step is pinned to a patched release and asserted", () => {
  const files = fs.readdirSync(path.dirname(workflowPath("ci.yml")))
    .filter((f) => /\.ya?ml$/.test(f));
  const results = files.map((f) => nodePinProblems(loadWorkflow(f), f));
  assert.ok(
    results.reduce((n, r) => n + r.found, 0) > 0,
    "expected at least one actions/setup-node step",
  );
  assert.deepEqual(results.flatMap((r) => r.problems), []);
});

test("an exact patched release with its assertion passes", () => {
  for (const version of ["22.24.0", "24.24.1", "26.15.1"]) {
    const { found, problems } = nodePinProblems(sample(version, assertion(version)), "x.yml");
    assert.equal(found, 1);
    assert.deepEqual(problems, []);
  }
});

test("floating, unpatched and unknown Node versions are reported", () => {
  for (const version of ["22", "lts/*", "22.x", "22.23.9", "26.15.0", "20.99.0"]) {
    const { problems } = nodePinProblems(sample(version, assertion(version)), "x.yml");
    assert.equal(problems.length, 1, `expected '${version}' to be reported`);
  }
});

test("a missing, late, mismatched or skippable assertion is reported", () => {
  const cases = [
    [],
    ["      - run: npm install -g left-pad@1.3.0", ...assertion("22.24.0")],
    assertion("22.24.1"),
    [...assertion("22.24.0"), "        continue-on-error: true"],
    [...assertion("22.24.0"), "        if: github.event_name == 'push'"],
  ];
  for (const after of cases) {
    const { problems } = nodePinProblems(sample("22.24.0", after), "x.yml");
    assert.equal(problems.length, 1, `expected a problem for: ${after.join(" | ")}`);
  }
});
