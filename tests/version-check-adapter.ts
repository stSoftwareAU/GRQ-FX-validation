// Temporary bridge for the existing assertions during the Python logic port.
// Removed when the version-guard tests move to unittest in the next PR.

export type ShellFiles = Record<string, string>;
interface VersionRef {
  source: string;
  version: string;
}
interface ConsistencyResult {
  consistent: boolean;
  version: string | null;
  refs: VersionRef[];
  mismatches: VersionRef[];
  message: string;
}
interface BumpEvaluation {
  ok: boolean;
  reason: string;
  message: string;
}

function python<T>(name: string, ...args: unknown[]): T {
  const result = new Deno.Command("python3", {
    cwd: new URL("../", import.meta.url),
    args: [
      "-B",
      "-c",
      "import json, sys; from helpers import version_check; " +
      "name, args = json.loads(sys.argv[1]); " +
      "target = getattr(version_check, name); " +
      "print(json.dumps(target(*args) if callable(target) else target))",
      JSON.stringify([name, args]),
    ],
    stdin: "null",
    stdout: "piped",
    stderr: "piped",
  }).outputSync();
  if (!result.success) {
    throw new Error(
      `Python version guard failed: ${new TextDecoder().decode(result.stderr)}`,
    );
  }
  return JSON.parse(new TextDecoder().decode(result.stdout));
}

export const APP_SHELL_FILES = python<string[]>("APP_SHELL_FILES");
export const isValidSemver = (version: string) =>
  python<boolean>("is_valid_semver", version);
export const isAppShellFile = (name: string) =>
  python<boolean>("is_app_shell_file", name);
export const appShellChanges = (names: readonly string[]) =>
  python<string[]>("app_shell_changes", names);
export const extractVersionRefs = (name: string, content: string) =>
  python<VersionRef[]>("extract_version_refs", name, content);
export const collectVersionRefs = (files: ShellFiles) =>
  python<VersionRef[]>("collect_version_refs", files);
export const checkConsistency = (files: ShellFiles) =>
  python<ConsistencyResult>("check_consistency", files);
export const evaluateBump = (args: {
  changedAppShellFiles: readonly string[];
  baseVersion: string | null;
  head: ConsistencyResult;
}) =>
  python<BumpEvaluation>(
    "evaluate_bump",
    args.changedAppShellFiles,
    args.baseVersion,
    args.head,
  );
