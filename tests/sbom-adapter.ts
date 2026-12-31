// Retains the original assertions while the Python implementation owns the SBOM.
import { python } from "./python-adapter.ts";

interface Identity {
  name: string;
  version: string;
}
interface Hash {
  alg: string;
  content: string;
}
interface Component extends Identity {
  type: string;
  "bom-ref": string;
  purl?: string;
  hashes?: Hash[];
  externalReferences?: { type: string; url: string }[];
}
interface BuildOptions {
  application: Identity;
  denoLock: unknown;
  cdnSources: string[];
  timestamp: string;
}
interface Sbom {
  bomFormat: string;
  specVersion: string;
  version: number;
  metadata: {
    timestamp: string;
    tools: Identity[];
    component: Component;
  };
  components: Component[];
}
const call = <T>(name: string, ...args: unknown[]) =>
  python<T>("scripts.gen_sbom", name, ...args);

export const denoModuleIdentity = (url: string) =>
  call<(Identity & { baseUrl: string }) | null>("deno_module_identity", url);
export const parseDenoLockComponents = (lock: unknown) =>
  call<Component[]>("parse_deno_lock_components", lock);
export const sriToHash = (integrity: string) =>
  call<Hash | null>("sri_to_hash", integrity);
export const cdnUrlIdentity = (url: string) =>
  call<Identity | null>("cdn_url_identity", url);
export const parseCdnComponents = (text: string) =>
  call<Component[]>("parse_cdn_components", text);
export const mergeComponents = (...lists: Component[][]) =>
  call<Component[]>("merge_components", ...lists);
export const extractVersion = (source: string, fallback = "0.0.0") =>
  call<string>("extract_version", source, fallback);
export const buildSbom = (options: BuildOptions) =>
  call<Sbom>("build_sbom", options);
