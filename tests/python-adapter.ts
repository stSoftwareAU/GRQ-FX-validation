// Temporary test-only bridge; Python owns the implementations during the port.
export function python<T>(module: string, name: string, ...args: unknown[]): T {
  const result = new Deno.Command("python3", {
    cwd: new URL("../", import.meta.url),
    args: [
      "-B",
      "-c",
      "import importlib, json, sys; " +
      "module, name, args = json.loads(sys.argv[1]); " +
      "target = getattr(importlib.import_module(module), name); " +
      "print(json.dumps(target(*args) if callable(target) else target))",
      JSON.stringify([module, name, args]),
    ],
    stdin: "null",
    stdout: "piped",
    stderr: "piped",
  }).outputSync();
  if (!result.success) {
    throw new Error(new TextDecoder().decode(result.stderr));
  }
  return JSON.parse(new TextDecoder().decode(result.stdout));
}
