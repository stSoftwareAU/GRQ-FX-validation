"""Build the dashboard's CycloneDX inventory using the standard library.

The Deno lockfile remains an inventory input while the test suite uses Deno.
Browser components retain their pinned CDN versions and integrity digests.
"""

import base64
import binascii
from datetime import datetime, timezone
import json
from pathlib import Path
import re


CDN_PATTERNS = (
    re.compile(r'''https://cdn\.jsdelivr\.net/npm/((?:@[^/]+/)?[^@/"'\s]+)@([^/"'\s]+)'''),
    re.compile(r'''https://cdnjs\.cloudflare\.com/ajax/libs/([^/"'\s]+)/([^/"'\s]+)'''),
    re.compile(r'''https://unpkg\.com/((?:@[^/]+/)?[^@/"'\s]+)@([^/"'\s]+)'''),
)
SRI_ALGORITHMS = {"sha256": "SHA-256", "sha384": "SHA-384", "sha512": "SHA-512"}


def deno_module_identity(url: str) -> dict | None:
    match = re.match(r"^https?://([^/]+)/(.+?)@([^/]+)(?:/|$)", url)
    if not match:
        return None
    host, package, version = match.groups()
    return {
        "name": f"{host}/{package}",
        "version": version,
        "baseUrl": f"https://{host}/{package}@{version}/",
    }


def parse_deno_lock_components(lock: dict | None) -> list[dict]:
    found = {}
    for url in (lock or {}).get("remote", {}) or {}:
        identity = deno_module_identity(url)
        if identity is None:
            continue
        reference = f"{identity['name']}@{identity['version']}"
        found.setdefault(reference, {
            "type": "library",
            "name": identity["name"],
            "version": identity["version"],
            "bom-ref": reference,
            "externalReferences": [{"type": "distribution", "url": identity["baseUrl"]}],
        })
    return list(found.values())


def sri_to_hash(integrity: str | None) -> dict | None:
    tokens = (integrity or "").strip().split()
    match = re.fullmatch(r"(sha256|sha384|sha512)-(.+)", tokens[0]) if tokens else None
    if match is None:
        return None
    algorithm, encoded = match.groups()
    try:
        digest = base64.b64decode(encoded + "=" * (-len(encoded) % 4), validate=True)
    except (ValueError, binascii.Error):
        return None
    return {"alg": SRI_ALGORITHMS[algorithm], "content": digest.hex()}


def cdn_url_identity(url: str) -> dict | None:
    for pattern in CDN_PATTERNS:
        match = pattern.search(url)
        if match:
            return {"name": match[1], "version": match[2]}
    return None


def cdn_component(identity: dict, digest: dict | None = None) -> dict:
    reference = f"pkg:npm/{identity['name']}@{identity['version']}"
    component = {"type": "library", **identity, "purl": reference, "bom-ref": reference}
    if digest is not None:
        component["hashes"] = [digest]
    return component


def parse_cdn_components(text: str) -> list[dict]:
    components = []
    for tag in re.findall(r"<(?:script|link)\b[^<>]*>", text, re.IGNORECASE):
        url = re.search(r'''(?:src|href)\s*=\s*["']([^"']+)["']''', tag, re.IGNORECASE)
        identity = cdn_url_identity(url[1]) if url else None
        if identity is None:
            continue
        integrity = re.search(r'''integrity\s*=\s*["']([^"']+)["']''', tag, re.IGNORECASE)
        components.append(cdn_component(identity, sri_to_hash(integrity[1]) if integrity else None))
    for pattern in CDN_PATTERNS:
        for match in pattern.finditer(text):
            components.append(cdn_component({"name": match[1], "version": match[2]}))
    return merge_components(components)


def merge_components(*lists: list[dict]) -> list[dict]:
    by_reference = {}
    for components in lists:
        for component in components:
            reference = component["bom-ref"]
            previous = by_reference.get(reference)
            if previous is None or ("hashes" not in previous and "hashes" in component):
                by_reference[reference] = component
    return list(by_reference.values())


def build_sbom(options: dict) -> dict:
    components = merge_components(*(parse_cdn_components(text) for text in options["cdnSources"]))
    components.extend(parse_deno_lock_components(options["denoLock"]))
    application = options["application"]
    return {
        "bomFormat": "CycloneDX",
        "specVersion": "1.5",
        "version": 1,
        "metadata": {
            "timestamp": options["timestamp"],
            "tools": [{"vendor": "stSoftwareAU", "name": "gen-sbom.py", "version": "1.0.0"}],
            "component": {
                "type": "application",
                **application,
                "bom-ref": f"{application['name']}@{application['version']}",
            },
        },
        "components": sorted(components, key=lambda component: component["bom-ref"]),
    }


def extract_version(source: str, fallback: str = "0.0.0") -> str:
    match = re.search(r'''const\s+VERSION\s*=\s*["']([^"']+)["']''', source)
    return match[1] if match else fallback


def read_maybe(path: Path) -> str:
    try:
        return path.read_text(encoding="utf-8")
    except FileNotFoundError:
        return ""


def main(root: Path | None = None, out_file: str = "sbom.cdx.json") -> dict:
    root = root or Path(__file__).resolve().parent.parent
    lock_text = read_maybe(root / "deno.lock")
    sbom = build_sbom({
        "application": {
            "name": "grq-fx-validation-dashboard",
            "version": extract_version(read_maybe(root / "docs/index.js")),
        },
        "denoLock": json.loads(lock_text) if lock_text else {},
        "cdnSources": [read_maybe(root / "docs/index.html"), read_maybe(root / "docs/sw.js")],
        "timestamp": datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z"),
    })
    Path(out_file).write_text(json.dumps(sbom, indent=2) + "\n", encoding="utf-8")
    print(f"[gen-sbom] Wrote {out_file}: {len(sbom['components'])} components "
          f"(application {sbom['metadata']['component']['version']}).")
    return sbom
