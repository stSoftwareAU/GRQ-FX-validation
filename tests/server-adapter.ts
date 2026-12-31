// Test-only transport to the Python owner; removed in the unittest port.
import { python } from "./python-adapter.ts";

export const DOCS_ROOT = python<string>("helpers.server", "DOCS_ROOT");
export const getFilePath = (url: string) =>
  python<string | null>("helpers.server", "get_file_path", url);
export const getMimeType = (filename: string) =>
  python<string>("helpers.server", "get_mime_type", filename);

export function handleRequest(request: Request): Promise<Response> {
  const result = python<{
    status: number;
    headers: Record<string, string>;
    body: string;
  }>("helpers.server", "handle_request", new URL(request.url).pathname);
  const body = Uint8Array.from(atob(result.body), (char) => char.charCodeAt(0));
  return Promise.resolve(
    new Response(body, { status: result.status, headers: result.headers }),
  );
}

export async function startServer() {
  const child = new Deno.Command("python3", {
    cwd: new URL("../", import.meta.url),
    args: ["-B", "helpers/server.py", "0"],
    stdin: "null",
    stdout: "piped",
    stderr: "null",
  }).spawn();
  const finished = child.status;
  const reader = child.stdout.getReader();
  const timeout = setTimeout(() => {
    try {
      child.kill("SIGTERM");
    } catch {
      // The child may already have exited while its stdout is being read.
    }
  }, 10000);
  try {
    let line = "";
    const decoder = new TextDecoder();
    while (!line.includes("\n")) {
      const { value, done } = await reader.read();
      if (done) {
        throw new Error(
          `Python server exited before listening: ${await finished}`,
        );
      }
      line += decoder.decode(value, { stream: true });
    }
    const addr = JSON.parse(line.split("\n", 1)[0]) as {
      hostname: string;
      port: number;
    };
    return {
      addr,
      finished,
      async shutdown() {
        child.kill("SIGTERM");
        await finished;
      },
    };
  } catch (error) {
    try {
      child.kill("SIGTERM");
    } catch {
      // Reading stdout also fails when Python has already exited.
    }
    await finished;
    throw error;
  } finally {
    clearTimeout(timeout);
    await reader.cancel();
    reader.releaseLock();
  }
}
