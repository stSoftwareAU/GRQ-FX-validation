// Temporary bridge: keep the existing assertions against the Python owner.
import { fromFileUrl } from "https://deno.land/std@0.208.0/path/mod.ts";

export interface Hash {
  alg: string;
  content: string;
}

export interface ExternalReference {
  type: string;
  url: string;
}

export interface Component {
  type: string;
  name: string;
  version: string;
  purl?: string;
  "bom-ref": string;
  hashes?: Hash[];
  externalReferences?: ExternalReference[];
}

export interface Tool {
  vendor: string;
  name: string;
  version: string;
}

export interface Sbom {
  bomFormat: string;
  specVersion: string;
  version: number;
  metadata: {
    timestamp: string;
    tools: Tool[];
    component: {
      type: string;
      name: string;
      version: string;
      "bom-ref": string;
    };
  };
  components: Component[];
}

export interface DenoModuleId {
  name: string;
  version: string;
  baseUrl: string;
}

export interface CdnId {
  name: string;
  version: string;
}

export interface BuildOptions {
  application: { name: string; version: string };
  denoLock: unknown;
  cdnSources: string[];
  timestamp: string;
}

const SCRIPT = fromFileUrl(new URL("../scripts/gen-sbom.py", import.meta.url));

function call<T>(name: string, ...args: unknown[]): T {
  const result = new Deno.Command("python3", {
    args: [
      "-B",
      "-c",
      "import json, runpy, sys; module = runpy.run_path(sys.argv[1]); print(json.dumps(module[sys.argv[2]](*json.loads(sys.argv[3]))))",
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

export const denoModuleIdentity = (url: string): DenoModuleId | null =>
  call("deno_module_identity", url);
export const parseDenoLockComponents = (lock: unknown): Component[] =>
  call("parse_deno_lock_components", lock);
export const sriToHash = (integrity: string): Hash | null =>
  call("sri_to_hash", integrity);
export const cdnUrlIdentity = (url: string): CdnId | null =>
  call("cdn_url_identity", url);
export const parseCdnComponents = (text: string): Component[] =>
  call("parse_cdn_components", text);
export const mergeComponents = (...lists: Component[][]): Component[] =>
  call("merge_components", ...lists);
export const buildSbom = (opts: BuildOptions): Sbom => call("build_sbom", opts);
export const extractVersion = (source: string, fallback = "0.0.0"): string =>
  call("extract_version", source, fallback);
