// Temporary bridge for the existing server assertions during the logic port.
import {
  fromFileUrl,
  resolve,
} from "https://deno.land/std@0.208.0/path/mod.ts";

const SCRIPT = fromFileUrl(new URL("../helpers/server.py", import.meta.url));
export const DOCS_ROOT = Deno.realPathSync(resolve("docs"));

function call<T>(name: string, ...args: unknown[]): T {
  const result = new Deno.Command("python3", {
    args: [
      "-B",
      "-c",
      `
import base64, json, runpy, sys
from pathlib import Path
module = runpy.run_path(sys.argv[1])
if sys.argv[2] == "read_failure":
    from unittest.mock import patch
    with patch.object(Path, "read_bytes", side_effect=PermissionError("fixture denied")):
        result = module["handle_request"](*json.loads(sys.argv[3]))
else:
    result = module[sys.argv[2]](*json.loads(sys.argv[3]))
if isinstance(result, Path):
    result = str(result)
elif sys.argv[2] in ("handle_request", "read_failure"):
    status, headers, body = result
    result = {"status": status, "headers": headers, "body": base64.b64encode(body).decode()}
print(json.dumps(result))
`,
      SCRIPT,
      name,
      JSON.stringify(args),
    ],
    stdin: "null",
    stdout: "piped",
    stderr: "piped",
  }).outputSync();
  if (!result.success) throw new Error(new TextDecoder().decode(result.stderr));
  return JSON.parse(new TextDecoder().decode(result.stdout));
}

export const getFilePath = (path: string, root = DOCS_ROOT): string | null =>
  call("get_file_path", path, root);
export const getMimeType = (name: string): string =>
  call("get_mime_type", name);

export function handleRequest(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const result = call<
    { status: number; headers: Record<string, string>; body: string }
  >(
    "handle_request",
    url.pathname,
  );
  return Promise.resolve(
    new Response(
      Uint8Array.from(atob(result.body), (c) => c.charCodeAt(0)),
      result,
    ),
  );
}

export async function startPythonServer(root = DOCS_ROOT) {
  const child = new Deno.Command("python3", {
    args: ["-B", SCRIPT, "0", "--root", root],
    stdin: "null",
    stdout: "piped",
    stderr: "null",
  }).spawn();
  const reader = child.stdout.getReader();
  let exited = false;
  try {
    let line = "";
    const decoder = new TextDecoder();
    while (!line.includes("\n")) {
      const { value, done } = await reader.read();
      if (done) {
        const status = await child.status;
        exited = true;
        throw new Error(`Server exited before startup: ${status.code}`);
      }
      line += decoder.decode(value, { stream: true });
    }
    const address = new URL(line.trim().slice("Serving ".length));
    await reader.cancel();
    return {
      addr: { hostname: address.hostname, port: Number(address.port) },
      async stop() {
        child.kill("SIGTERM");
        await child.status;
      },
    };
  } catch (error) {
    if (!exited) child.kill("SIGTERM");
    await child.status;
    throw error;
  } finally {
    reader.releaseLock();
  }
}

export const readFailureResponse = (): {
  status: number;
  headers: Record<string, string>;
  body: string;
} => call("read_failure", "/index.html");
