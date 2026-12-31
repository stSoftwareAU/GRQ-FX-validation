// Test-only transport, removed when the retained assertions move to unittest.
import { python } from "./python-adapter.ts";

export const DOCS_ROOT = python<string>("helpers.server", "DOCS_ROOT");
export function getFilePath(url: string): string | null {
  return python<[string, string] | null>(
    "helpers.server",
    "resolve_request",
    url,
  )?.[0] ?? null;
}

export function handleRequest(request: Request): Promise<Response> {
  const [status, headers, body] = python<[
    number,
    Record<string, string>,
    { base64: string },
  ]>("helpers.server", "read_response", new URL(request.url).pathname);
  return Promise.resolve(
    new Response(
      Uint8Array.from(atob(body.base64), (char) => char.charCodeAt(0)),
      { status, headers },
    ),
  );
}

export async function startServer() {
  const controller = new AbortController();
  const child = new Deno.Command("python3", {
    cwd: new URL("../", import.meta.url),
    args: ["-B", "helpers/server.py", "0"],
    signal: controller.signal,
    stdin: "null",
    stdout: "piped",
    stderr: "null",
  }).spawn();
  const finished = child.status;
  const reader = child.stdout.getReader();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    let line = "";
    const decoder = new TextDecoder();
    while (!line.includes("\n")) {
      const { value, done } = await reader.read();
      if (done) {
        throw new Error(
          `Python server exited before listening (code ${
            (await finished).code
          })`,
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
        controller.abort();
        await finished;
      },
    };
  } catch (error) {
    controller.abort();
    await finished;
    throw error;
  } finally {
    clearTimeout(timeout);
    await reader.cancel();
    reader.releaseLock();
  }
}
