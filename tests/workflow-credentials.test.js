// Issue #202: no workflow may depend on a shared push credential, and every
// job's rights are explicit.
//
// credentialFindings() and writeGrants() are pure checkers over workflow YAML
// text. The tests run them against every shipped workflow and against
// synthetic fixtures that each break one rule.
//
// Australian English: behaviour, organisation.

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import {
  collectActionRefs,
  parseYaml,
  workflowPath,
} from "./_workflow-yaml.js";

// Secrets a job may read. These are read-only scan and upload services, plus
// GITHUB_TOKEN, which the job's permissions bound. None can write to the
// repository.
const ALLOWED_SECRETS = new Set([
  "GITHUB_TOKEN",
  "CODECOV_TOKEN",
  "GITLEAKS_LICENSE",
  "SEMGREP_APP_TOKEN",
]);
const APP_CONTRACT = {
  "client-id": "${{ vars.DEPENDENCY_UPDATE_APP_CLIENT_ID }}",
  repositories: "${{ github.repository }}",
  "permission-contents": "write",
  "permission-pull-requests": "write",
};
const MINT_USES = "actions/create-github-app-token@";
const PR_USES = "peter-evans/create-pull-request@";
const TOKEN_FROM_MINT = /^\$\{\{\s*steps\.([A-Za-z0-9_-]+)\.outputs\.token\s*\}\}$/;
const FAILURE_FUNCTION = /(?:always|failure|cancelled)\s*\(\s*\)/i;
// Keys the checks depend on, found in a raw line. A key may follow a space,
// `{`, `,` or the start of the line, so `- { uses: x }` counts.
const CHECKED_KEY = /(?:^|[\s{,])["']?(?:uses|permissions|secrets)["']?\s*:/g;
const CHECKED_NAMES = new Set(["uses", "permissions", "secrets"]);

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function hasValue(value) {
  return value !== undefined && value !== null && value !== false;
}

function countOf(text, needle) {
  let count = 0;
  for (let at = text.indexOf(needle); at !== -1; at = text.indexOf(needle, at + needle.length)) {
    count++;
  }
  return count;
}

function skipSpace(text, i) {
  let j = i;
  while (j < text.length && /\s/.test(text[j])) j++;
  return j;
}

function nameEnd(text, i) {
  let j = i;
  while (j < text.length && /[A-Za-z0-9_]/.test(text[j])) j++;
  return j;
}

// Every `${{ ... }}` body in `text`, newlines included. An unclosed
// expression runs to the end of the text (fail closed).
function expressionBodies(text) {
  const bodies = [];
  let open = text.indexOf("${{");
  while (open !== -1) {
    const start = open + 3;
    const close = text.indexOf("}}", start);
    if (close === -1) {
      bodies.push(text.slice(start));
      break;
    }
    bodies.push(text.slice(start, close));
    open = text.indexOf("${{", close + 2);
  }
  return bodies;
}

// The secret names one expression reads, in order. A null entry is a read
// this check cannot name, such as secrets[matrix.name] or toJSON(secrets).
function secretReads(expression) {
  const reads = [];
  const word = /\bsecrets\b/gi;
  let m;
  while ((m = word.exec(expression)) !== null) {
    const after = skipSpace(expression, m.index + m[0].length);
    let name = null;
    if (expression[after] === ".") {
      const start = skipSpace(expression, after + 1);
      const end = nameEnd(expression, start);
      if (end > start) name = expression.slice(start, end);
    } else if (expression[after] === "[") {
      const open = skipSpace(expression, after + 1);
      const quote = expression[open];
      if (quote === "'" || quote === '"') {
        const start = open + 1;
        const end = nameEnd(expression, start);
        const close = skipSpace(expression, end + 1);
        if (end > start && expression[end] === quote && expression[close] === "]") {
          name = expression.slice(start, end);
        }
      }
    }
    reads.push(name);
  }
  return reads;
}

// Collect every string value, the value of every key named `if`, and the name
// of every key in CHECKED_NAMES.
function collectValues(node, strings, ifValues, keyNames) {
  if (typeof node === "string") {
    strings.push(node);
    return;
  }
  if (Array.isArray(node)) {
    for (const item of node) collectValues(item, strings, ifValues, keyNames);
    return;
  }
  if (isObject(node)) {
    for (const [key, value] of Object.entries(node)) {
      if (CHECKED_NAMES.has(key)) keyNames.push(key);
      if (key === "if" && typeof value === "string") ifValues.push(value);
      collectValues(value, strings, ifValues, keyNames);
    }
  }
}

function isMintStep(step) {
  return isObject(step) &&
    typeof step.uses === "string" &&
    step.uses.toLowerCase().startsWith(MINT_USES);
}

// Findings for one workflow, sorted so the output is stable. Each message
// names the job it concerns.
export function credentialFindings(yamlText) {
  const workflow = parseYaml(yamlText);
  const findings = [];
  const strings = [];
  const ifValues = [];
  const keyNames = [];
  collectValues(workflow, strings, ifValues, keyNames);

  // The subset parser can stop early on syntax it does not read. If the raw
  // text holds more expressions, or more uses/permissions/secrets keys, than
  // the parsed values do, some were never seen, so the check fails closed.
  // Whole-line comments are ignored. A line that only looks like such a key,
  // such as `run: echo permissions: x`, also fails closed: a false alarm is
  // accepted.
  const rawLines = yamlText.split("\n").filter((line) => !/^\s*#/.test(line));
  const rawExpressions = rawLines.reduce((n, line) => n + countOf(line, "${{"), 0);
  const parsedExpressions = strings.reduce((n, s) => n + countOf(s, "${{"), 0);
  const rawKeys = rawLines.reduce(
    (n, line) => n + [...line.matchAll(CHECKED_KEY)].length,
    0,
  );
  if (rawExpressions > parsedExpressions || rawKeys > keyNames.length) {
    findings.push("has syntax this check could not parse");
  }

  // Every expression body, plus bare `if:` values. An `if` that already holds
  // `${{ }}` is covered by its bodies, so it is not counted twice.
  const expressions = [];
  for (const s of strings) expressions.push(...expressionBodies(s));
  for (const value of ifValues) {
    if (!value.includes("${{")) expressions.push(value);
  }
  for (const expression of expressions) {
    for (const name of secretReads(expression)) {
      if (name === null) {
        findings.push("reads secrets it does not name");
      } else if (!ALLOWED_SECRETS.has(name.toUpperCase())) {
        findings.push(`reads the shared secret ${name.toUpperCase()}`);
      }
    }
  }

  const jobs = isObject(workflow?.jobs) ? workflow.jobs : {};
  for (const [id, job] of Object.entries(jobs)) {
    if (job?.secrets === "inherit") findings.push(`${id}: inherits every secret`);
    const steps = Array.isArray(job?.steps) ? job.steps : [];
    steps.forEach((step, index) => {
      if (!isObject(step) || typeof step.uses !== "string") return;
      const uses = step.uses.toLowerCase();
      const inputs = isObject(step.with) ? step.with : {};

      if (uses.startsWith(PR_USES)) {
        if (Object.prototype.hasOwnProperty.call(inputs, "branch-token")) {
          findings.push(`${id}: pushes the branch with a second token`);
        }
        if (typeof step.if === "string" && FAILURE_FUNCTION.test(step.if)) {
          findings.push(`${id}: opens a pull request after a failed mint`);
        }
        const match = typeof inputs.token === "string"
          ? TOKEN_FROM_MINT.exec(inputs.token)
          : null;
        const minted = match !== null &&
          steps.slice(0, index).some(
            (earlier) => isMintStep(earlier) && earlier.id === match[1],
          );
        if (!minted) {
          findings.push(`${id}: opens a pull request without a minted App token`);
        }
      }

      if (uses.startsWith(MINT_USES)) {
        if (!isDeepStrictEqual(inputs, APP_CONTRACT)) {
          findings.push(`${id}: mints a token outside the App contract`);
        }
        if (hasValue(step["continue-on-error"]) || hasValue(job?.["continue-on-error"])) {
          findings.push(`${id}: hides a refused mint`);
        }
      }
    });
  }
  return findings.sort();
}

function grantedScopes(declared) {
  if (declared === undefined || declared === null) return ["undeclared"];
  if (!isObject(declared)) return [String(declared)];
  return Object.entries(declared)
    .filter(([, level]) => level !== "read" && level !== "none")
    .map(([scope]) => scope)
    .sort();
}

// Job ID -> sorted list of write scopes, from the job's own permissions or the
// workflow's. Jobs with no write scope are omitted.
export function writeGrants(yamlText) {
  const workflow = parseYaml(yamlText);
  const grants = {};
  const jobs = isObject(workflow?.jobs) ? workflow.jobs : {};
  for (const [id, job] of Object.entries(jobs)) {
    const declared = job?.permissions ?? workflow?.permissions;
    const scopes = grantedScopes(declared);
    if (scopes.length > 0) grants[id] = scopes;
  }
  return grants;
}

function workflowFiles() {
  const dir = path.dirname(workflowPath("ci.yml"));
  return fs.readdirSync(dir).filter((f) => /\.ya?ml$/.test(f)).sort();
}

function readWorkflow(file) {
  return fs.readFileSync(workflowPath(file), "utf8");
}

// --------------------------------------------------------------------
// Fixtures
// --------------------------------------------------------------------

// Each line ends with a newline, so fragments can be swapped cleanly.
function block(lines) {
  return lines.map((line) => `${line}\n`).join("");
}

const HEAD = block([
  "name: Fixture",
  "on:",
  "  schedule:",
  '    - cron: "0 6 * * 1"',
  "  workflow_dispatch:",
  "permissions:",
  "  contents: read",
  "jobs:",
  "  scan:",
  "    runs-on: ubuntu-latest",
  "    timeout-minutes: 10",
  "    steps:",
  "      - uses: actions/checkout@de0fac2e4500dabe0009e67214ff5f5447ce83dd",
  "        with:",
  "          persist-credentials: false",
  "      - name: Scan",
  "        env:",
  "          SCAN_TOKEN: ${{ secrets.GITHUB_TOKEN }}",
  "        run: echo scanning",
  "  propose:",
  "    needs: scan",
  "    if: needs.scan.outputs.changed == 'true'",
  "    runs-on: ubuntu-latest",
  "    timeout-minutes: 10",
  "    permissions:",
  "      contents: read",
  "      id-token: write",
  "    steps:",
]);

const CHECKOUT = block([
  "      - uses: actions/checkout@de0fac2e4500dabe0009e67214ff5f5447ce83dd",
  "        with:",
  "          persist-credentials: false",
]);

const MINT = block([
  "      - name: Mint the App token",
  "        id: app-token",
  "        uses: actions/create-github-app-token@acaece7d8da19e4b5d04e168913c70a76932682e",
  "        with:",
  "          client-id: ${{ vars.DEPENDENCY_UPDATE_APP_CLIENT_ID }}",
  "          repositories: ${{ github.repository }}",
  "          permission-contents: write",
  "          permission-pull-requests: write",
]);

const OPEN_PR = block([
  "      - name: Open the pull request",
  "        uses: peter-evans/create-pull-request@22a9089034f40e5a961c8808d113e2c98fb63676",
  "        with:",
  "          token: ${{ steps.app-token.outputs.token }}",
  '          commit-message: "chore: update"',
  '          title: "chore: update"',
  "          branch: chore/example",
  '          body: "Automated."',
]);

const GOOD = HEAD + CHECKOUT + MINT + OPEN_PR;

// Replace one fragment of GOOD. The fragment must occur exactly once, and the
// replacement must change the text.
function mutate(old, replacement) {
  assert.equal(
    countOf(GOOD, old),
    1,
    `fixture fragment must occur exactly once: ${JSON.stringify(old)}`,
  );
  const text = GOOD.replace(old, () => replacement);
  assert.notEqual(text, GOOD, `replacement must change the fixture: ${JSON.stringify(old)}`);
  return text;
}

// --------------------------------------------------------------------
// Tests
// --------------------------------------------------------------------

test("every workflow passes the credential checks", () => {
  const files = workflowFiles();
  assert.ok(
    files.includes("deno-outdated.yml"),
    `expected deno-outdated.yml among the checked workflows, saw ${JSON.stringify(files)}`,
  );
  const byFile = {};
  for (const file of files) {
    const findings = credentialFindings(readWorkflow(file));
    if (findings.length > 0) byFile[file] = findings;
  }
  assert.deepEqual(byFile, {});
});

test("write grants across all workflows are exactly the expected ones", () => {
  const grants = {};
  for (const file of workflowFiles()) {
    const byJob = writeGrants(readWorkflow(file));
    if (Object.keys(byJob).length > 0) grants[file] = byJob;
  }
  assert.deepEqual(grants, {
    "ci.yml": { "deploy-pages": ["id-token", "pages"] },
    "deno-outdated.yml": { propose: ["id-token"] },
  });
});

test("only deno-outdated.yml opens pull requests", () => {
  const users = workflowFiles().filter((file) =>
    collectActionRefs(parseYaml(readWorkflow(file))).some(
      (ref) => ref.action.toLowerCase() === "peter-evans/create-pull-request",
    ),
  );
  assert.deepEqual(users, ["deno-outdated.yml"]);
});

test("the synthetic good workflow has no credential findings", () => {
  assert.deepEqual(credentialFindings(GOOD), []);
});

const MUTATIONS = [
  [
    "ACTIONS_PUSH read with a dotted name",
    "SCAN_TOKEN: ${{ secrets.GITHUB_TOKEN }}",
    "SCAN_TOKEN: ${{ secrets.ACTIONS_PUSH }}",
    ["reads the shared secret ACTIONS_PUSH"],
  ],
  [
    "ACTIONS_PUSH read with an indexed name",
    "SCAN_TOKEN: ${{ secrets.GITHUB_TOKEN }}",
    "SCAN_TOKEN: ${{ secrets['ACTIONS_PUSH'] }}",
    ["reads the shared secret ACTIONS_PUSH"],
  ],
  [
    "ACTIONS_PUSH read in another case",
    "SCAN_TOKEN: ${{ secrets.GITHUB_TOKEN }}",
    "SCAN_TOKEN: ${{ Secrets.actions_push }}",
    ["reads the shared secret ACTIONS_PUSH"],
  ],
  [
    "ACTIONS_PUSH split over lines in a | block",
    "        run: echo scanning\n",
    "        run: |\n          echo ${{\n            secrets.ACTIONS_PUSH\n          }}\n",
    ["reads the shared secret ACTIONS_PUSH"],
  ],
  [
    "ACTIONS_PUSH in a bare if",
    "    if: needs.scan.outputs.changed == 'true'\n",
    "    if: secrets.ACTIONS_PUSH != ''\n",
    ["reads the shared secret ACTIONS_PUSH"],
  ],
  [
    "expression never closed",
    "SCAN_TOKEN: ${{ secrets.GITHUB_TOKEN }}",
    "SCAN_TOKEN: ${{ secrets.ACTIONS_PUSH",
    ["reads the shared secret ACTIONS_PUSH"],
  ],
  [
    "toJSON(secrets)",
    "${{ secrets.GITHUB_TOKEN }}",
    "${{ toJSON(secrets) }}",
    ["reads secrets it does not name"],
  ],
  [
    "secrets indexed by a variable",
    "${{ secrets.GITHUB_TOKEN }}",
    "${{ secrets[matrix.name] }}",
    ["reads secrets it does not name"],
  ],
  [
    "secrets: inherit on a job",
    "  scan:\n    runs-on: ubuntu-latest\n",
    "  scan:\n    secrets: inherit\n    runs-on: ubuntu-latest\n",
    ["scan: inherits every secret"],
  ],
  [
    "token falls back to GITHUB_TOKEN",
    "          token: ${{ steps.app-token.outputs.token }}\n",
    "          token: ${{ steps.app-token.outputs.token || secrets.GITHUB_TOKEN }}\n",
    ["propose: opens a pull request without a minted App token"],
  ],
  [
    "token is github.token",
    "          token: ${{ steps.app-token.outputs.token }}\n",
    "          token: ${{ github.token }}\n",
    ["propose: opens a pull request without a minted App token"],
  ],
  [
    "token input removed",
    "          token: ${{ steps.app-token.outputs.token }}\n",
    "",
    ["propose: opens a pull request without a minted App token"],
  ],
  [
    "mint step after the PR step",
    MINT + OPEN_PR,
    OPEN_PR + MINT,
    ["propose: opens a pull request without a minted App token"],
  ],
  [
    "mint step missing",
    MINT,
    "",
    ["propose: opens a pull request without a minted App token"],
  ],
  [
    "branch-token input",
    "          token: ${{ steps.app-token.outputs.token }}\n",
    "          token: ${{ steps.app-token.outputs.token }}\n          branch-token: ${{ steps.app-token.outputs.token }}\n",
    ["propose: pushes the branch with a second token"],
  ],
  [
    "if: always() on the PR step",
    "      - name: Open the pull request\n",
    "      - name: Open the pull request\n        if: always()\n",
    ["propose: opens a pull request after a failed mint"],
  ],
  [
    "if: failure() on the PR step",
    "      - name: Open the pull request\n",
    "      - name: Open the pull request\n        if: failure()\n",
    ["propose: opens a pull request after a failed mint"],
  ],
  [
    "if: ${{ !cancelled() }} on the PR step",
    "      - name: Open the pull request\n",
    "      - name: Open the pull request\n        if: ${{ !cancelled() }}\n",
    ["propose: opens a pull request after a failed mint"],
  ],
  [
    "continue-on-error on the mint step",
    "      - name: Mint the App token\n",
    "      - name: Mint the App token\n        continue-on-error: true\n",
    ["propose: hides a refused mint"],
  ],
  [
    "continue-on-error on the job",
    "  propose:\n",
    "  propose:\n    continue-on-error: true\n",
    ["propose: hides a refused mint"],
  ],
  [
    "private key read from a secret",
    "          permission-pull-requests: write\n",
    "          permission-pull-requests: write\n          private-key: ${{ secrets.DEPENDENCY_UPDATE_APP_PRIVATE_KEY }}\n",
    [
      "propose: mints a token outside the App contract",
      "reads the shared secret DEPENDENCY_UPDATE_APP_PRIVATE_KEY",
    ],
  ],
  [
    "repositories widened to another repository",
    "repositories: ${{ github.repository }}",
    "repositories: ${{ github.repository }}, octo/other",
    ["propose: mints a token outside the App contract"],
  ],
  [
    "extra permission-workflows: write",
    "          permission-pull-requests: write\n",
    "          permission-pull-requests: write\n          permission-workflows: write\n",
    ["propose: mints a token outside the App contract"],
  ],
  [
    "permission lines removed",
    "          permission-contents: write\n          permission-pull-requests: write\n",
    "",
    ["propose: mints a token outside the App contract"],
  ],
  [
    "unparsed block indicator with an expression in it",
    "        run: echo scanning\n",
    "        run: |+\n          echo ${{ secrets.ACTIONS_PUSH }}\n",
    ["has syntax this check could not parse"],
  ],
  [
    "PR step written as a one-line flow mapping",
    OPEN_PR,
    "      - { uses: peter-evans/create-pull-request@22a9089034f40e5a961c8808d113e2c98fb63676 }\n",
    ["has syntax this check could not parse"],
  ],
  [
    "PR step after a | block indicator the parser does not read",
    "        run: echo scanning\n",
    '        run: |+\n          echo scanning\n      - uses: peter-evans/create-pull-request@22a9089034f40e5a961c8808d113e2c98fb63676\n        with:\n          commit-message: "chore: update"\n',
    ["scan: opens a pull request without a minted App token"],
  ],
  [
    "PR step in the scan job with no mint and no token",
    "        run: echo scanning\n",
    '        run: echo scanning\n      - uses: peter-evans/create-pull-request@22a9089034f40e5a961c8808d113e2c98fb63676\n        with:\n          commit-message: "chore: update"\n',
    ["scan: opens a pull request without a minted App token"],
  ],
];

for (const [name, old, replacement, expected] of MUTATIONS) {
  test(`credential check flags: ${name}`, () => {
    assert.deepEqual(credentialFindings(mutate(old, replacement)), expected);
  });
}

const LOOK_ALIKES = [
  [
    "prose mentions secrets.ACTIONS_PUSH outside an expression",
    "        run: echo scanning\n",
    "        run: echo no secrets.ACTIONS_PUSH here\n",
  ],
  [
    "a whole-line comment holds an expression",
    "      - name: Scan\n",
    "      # ${{ secrets.ACTIONS_PUSH }}\n      - name: Scan\n",
  ],
  [
    "lower-case github_token is still GITHUB_TOKEN",
    "${{ secrets.GITHUB_TOKEN }}",
    "${{ secrets.github_token }}",
  ],
  [
    "extra inner whitespace in the App token expression",
    "token: ${{ steps.app-token.outputs.token }}",
    "token: ${{   steps.app-token.outputs.token   }}",
  ],
];

for (const [name, old, replacement] of LOOK_ALIKES) {
  test(`credential check passes look-alike: ${name}`, () => {
    assert.deepEqual(credentialFindings(mutate(old, replacement)), []);
  });
}

const GRANT_FIXTURES = [
  [
    "contents: write is a grant",
    [
      "name: Grants",
      "on: push",
      "jobs:",
      "  job:",
      "    runs-on: ubuntu-latest",
      "    permissions:",
      "      contents: write",
    ].join("\n"),
    { job: ["contents"] },
  ],
  [
    "write-all at the top level shows as itself",
    [
      "name: Grants",
      "on: push",
      "permissions: write-all",
      "jobs:",
      "  job:",
      "    runs-on: ubuntu-latest",
    ].join("\n"),
    { job: ["write-all"] },
  ],
  [
    "no permissions anywhere is undeclared",
    [
      "name: Grants",
      "on: push",
      "jobs:",
      "  job:",
      "    runs-on: ubuntu-latest",
    ].join("\n"),
    { job: ["undeclared"] },
  ],
  [
    "contents: none is not a grant",
    [
      "name: Grants",
      "on: push",
      "jobs:",
      "  job:",
      "    runs-on: ubuntu-latest",
      "    permissions:",
      "      contents: none",
    ].join("\n"),
    {},
  ],
];

for (const [name, text, expected] of GRANT_FIXTURES) {
  test(`write grants: ${name}`, () => {
    assert.deepEqual(writeGrants(text), expected);
  });
}
