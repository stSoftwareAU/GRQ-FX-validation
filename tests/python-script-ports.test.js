// Exercise the deployed SBOM command against the checked-out dependency inputs.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { loadWorkflow } from "./_workflow-yaml.js";

test("Python SBOM workflow command inventories pinned browser and Deno dependencies", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "python-sbom-"));
  t.after(() => fs.rmSync(root, { recursive: true }));
  for (const folder of ["docs", "scripts"]) {
    fs.mkdirSync(path.join(root, folder));
  }
  for (const name of [
    "deno.lock", "docs/index.html", "docs/index.js", "docs/sw.js",
    "scripts/gen-sbom.py", "scripts/gen_sbom.py",
  ]) {
    fs.copyFileSync(name, path.join(root, name));
  }
  const step = loadWorkflow("sbom.yml").jobs.sbom.steps.find((s) => s.name === "Generate SBOM");
  const result = spawnSync("bash", ["-euo", "pipefail", "-c", step.run], {
    cwd: root, encoding: "utf8", timeout: 10000, stdio: ["ignore", "pipe", "pipe"],
  });
  assert.equal(result.status, 0, result.error?.message ?? result.stderr);
  const sbom = JSON.parse(fs.readFileSync(path.join(root, "sbom.cdx.json"), "utf8"));
  assert.equal(sbom.bomFormat, "CycloneDX");
  assert.equal(sbom.specVersion, "1.5");
  assert.equal(sbom.metadata.tools[0].name, "gen-sbom.py");
  assert.equal(sbom.metadata.component.version,
    fs.readFileSync("docs/index.js", "utf8").match(/const VERSION = "([^"]+)"/)[1]);
  const browser = sbom.components.filter((component) => component.purl?.startsWith("pkg:npm/"));
  assert.deepEqual(browser.map((component) => component.name), [
    "bootstrap", "chart.js", "chartjs-adapter-date-fns",
  ]);
  for (const component of browser) {
    assert.equal(component.hashes[0].alg, "SHA-384");
    assert.match(component.hashes[0].content, /^[0-9a-f]{96}$/);
  }
  assert.ok(sbom.components.some((component) => component.name === "deno.land/std"));
});
