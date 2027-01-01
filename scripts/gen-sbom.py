#!/usr/bin/env python3
"""Generate CycloneDX 1.5 from deno.lock and the browser CDN assets.

Usage: python3 -B scripts/gen-sbom.py [--root ROOT] [--output FILE]
The repository beside this script is the default root; output is sbom.cdx.json
in the current directory. Required input and output errors fail the command.
"""

import argparse
import base64
import binascii
from datetime import datetime, timezone
from html.parser import HTMLParser
import json
from pathlib import Path
import re
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from helpers.version_check import extract_version_refs


def deno_module_identity(url: str) -> dict | None:
    for scheme in ("https://", "http://"):
        if url.startswith(scheme):
            host, _, path = url[len(scheme):].partition("/")
            separator = path.find("@", 1)
            package, tail = path[:separator], path[separator + 1:]
            version = tail.split("/", 1)[0]
            if host and package and separator > 0 and version:
                return {"name": f"{host}/{package}", "version": version,
                        "baseUrl": f"https://{host}/{package}@{version}/"}
    return None


def parse_deno_lock_components(lock: dict) -> list[dict]:
    remote = lock.get("remote", {})
    if not isinstance(remote, dict):
        raise ValueError("deno.lock remote must be an object")
    found = {}
    for url in remote:
        identity = deno_module_identity(url)
        if identity:
            ref = f"{identity['name']}@{identity['version']}"
            found.setdefault(ref, {
                "type": "library", "name": identity["name"],
                "version": identity["version"], "bom-ref": ref,
                "externalReferences": [{"type": "distribution", "url": identity["baseUrl"]}],
            })
    return list(found.values())


def sri_to_hash(integrity: str) -> dict | None:
    tokens = integrity.split()
    if not tokens:
        return None
    algorithm, _, digest = tokens[0].partition("-")
    algorithms = {"sha256": "SHA-256", "sha384": "SHA-384", "sha512": "SHA-512"}
    if algorithm not in algorithms or not digest:
        return None
    try:
        # Like atob, accept unpadded base64 but reject malformed padding.
        if "=" not in digest:
            digest += "=" * (-len(digest) % 4)
        # Python 3.10's validate lets surplus padding through.
        if len(digest) % 4:
            return None
        content = base64.b64decode(digest, validate=True).hex()
        return {"alg": algorithms[algorithm], "content": content}
    except (ValueError, binascii.Error):
        return None


# One non-overlapping token scan covers both HTML attributes and JS URL lists.
URLS = re.compile(r'https://[^\s\"\'<>]+')


def cdn_url_identity(url: str) -> dict | None:
    for match in URLS.finditer(url):
        token = match[0]
        for prefix in ("https://cdn.jsdelivr.net/npm/", "https://unpkg.com/"):
            if token.startswith(prefix):
                package = token[len(prefix):]
                separator = package.find("@", 1)
                name, tail = package[:separator], package[separator + 1:]
                version = tail.split("/", 1)[0]
                parts = name.split("/")
                valid_name = (len(parts) == 1 and not name.startswith("@")) or (
                    len(parts) == 2 and parts[0].startswith("@") and len(parts[0]) > 1
                )
                if separator > 0 and name and version and valid_name and all(parts):
                    return {"name": name, "version": version}
        prefix = "https://cdnjs.cloudflare.com/ajax/libs/"
        if token.startswith(prefix):
            parts = token[len(prefix):].split("/", 2)
            if len(parts) >= 2 and parts[0] and parts[1]:
                return {"name": parts[0], "version": parts[1]}
    return None


def cdn_component(identity: dict, digest: dict | None = None) -> dict:
    ref = f"pkg:npm/{identity['name']}@{identity['version']}"
    component = {"type": "library", "name": identity["name"],
                 "version": identity["version"], "purl": ref, "bom-ref": ref}
    if digest:
        component["hashes"] = [digest]
    return component


class CdnTags(HTMLParser):
    def __init__(self):
        super().__init__()
        self.components = []

    def handle_starttag(self, tag, attrs):
        if tag not in ("script", "link"):
            return
        attrs = dict(attrs)
        identity = cdn_url_identity(attrs.get("src") or attrs.get("href") or "")
        if identity:
            digest = sri_to_hash(attrs.get("integrity") or "")
            self.components.append(cdn_component(identity, digest))


def parse_cdn_components(text: str) -> list[dict]:
    parser = CdnTags()
    parser.feed(text)
    bare = []
    for match in URLS.finditer(text):
        identity = cdn_url_identity(match[0])
        if identity:
            bare.append(cdn_component(identity))
    return merge_components(parser.components, bare)


def merge_components(*lists: list[dict]) -> list[dict]:
    found = {}
    for components in lists:
        for component in components:
            ref = component["bom-ref"]
            existing = found.get(ref)
            if existing is None or ("hashes" not in existing and "hashes" in component):
                found[ref] = component
    return list(found.values())


def build_sbom(options: dict) -> dict:
    cdn = merge_components(*(parse_cdn_components(text) for text in options["cdnSources"]))
    components = cdn + parse_deno_lock_components(options["denoLock"])
    application = options["application"]
    return {
        "bomFormat": "CycloneDX", "specVersion": "1.5", "version": 1,
        "metadata": {
            "timestamp": options["timestamp"],
            "tools": [{"vendor": "stSoftwareAU", "name": "gen-sbom.py", "version": "1.0.0"}],
            "component": {"type": "application", "name": application["name"],
                          "version": application["version"],
                          "bom-ref": f"{application['name']}@{application['version']}"},
        },
        "components": sorted(components, key=lambda component: component["bom-ref"]),
    }


def extract_version(source: str, fallback: str = "0.0.0") -> str:
    for ref in extract_version_refs("docs/index.js", source):
        if ref["source"] == "docs/index.js VERSION constant":
            return ref["version"]
    return fallback


def main(root: Path, output: Path) -> dict:
    lock = json.loads((root / "deno.lock").read_text(encoding="utf-8"))
    if not isinstance(lock, dict):
        raise ValueError("deno.lock must contain a JSON object")
    sbom = build_sbom({
        "application": {"name": "grq-fx-validation-dashboard",
                        "version": extract_version((root / "docs/index.js").read_text(encoding="utf-8"))},
        "denoLock": lock,
        "cdnSources": [(root / name).read_text(encoding="utf-8")
                       for name in ("docs/index.html", "docs/sw.js")],
        "timestamp": datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z"),
    })
    output.write_text(json.dumps(sbom, indent=2) + "\n", encoding="utf-8")
    print(f"[gen-sbom] Wrote {output}: {len(sbom['components'])} components "
          f"(application {sbom['metadata']['component']['version']}).")
    return sbom


def cli() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[1])
    parser.add_argument("--output", type=Path, default=Path("sbom.cdx.json"))
    args = parser.parse_args()
    try:
        main(args.root, args.output)
    except (OSError, ValueError) as error:
        print(f"[gen-sbom] Failed: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(cli())
