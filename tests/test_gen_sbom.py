"""SBOM contracts migrated from gen-sbom.test.ts, plus actual CLI output."""

from datetime import datetime
import importlib.util
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "scripts/gen-sbom.py"
spec = importlib.util.spec_from_file_location("gen_sbom", SCRIPT)
sbom = importlib.util.module_from_spec(spec)
spec.loader.exec_module(sbom)

BOOTSTRAP_SRI = "sha384-QWTKZyjpPEjISv5WaRU9OFeRpok6YctnYmDr5pNlyT2bRjXh0JMhjY6hW+ALEwIH"
CHART_SRI = "sha384-XcdcwHqIPULERb2yDEM4R0XaQKU3YnDsrTmjACBZyfdVVqjh6xQ4/DCMd7XLcA6Y"


class SbomTests(unittest.TestCase):
    def test_deno_std_identity(self):
        identity = sbom.deno_module_identity("https://deno.land/std@0.208.0/path/mod.ts")
        self.assertEqual(identity, {"name": "deno.land/std", "version": "0.208.0",
                                    "baseUrl": "https://deno.land/std@0.208.0/"})

    def test_deno_multisegment_identity(self):
        identity = sbom.deno_module_identity("https://deno.land/x/foo@1.2.3/lib/mod.ts")
        self.assertEqual(identity["name"], "deno.land/x/foo")
        self.assertEqual(identity["version"], "1.2.3")

    def test_unversioned_deno_url(self):
        self.assertIsNone(sbom.deno_module_identity("https://example.com/no/version.ts"))

    def test_scoped_deno_identity(self):
        for scheme in ("http", "https"):
            for suffix in ("", "/mod.js", "/w@2.js"):
                with self.subTest(scheme=scheme, suffix=suffix):
                    self.assertEqual(sbom.deno_module_identity(
                        f"{scheme}://esm.sh/@scope/pkg@1.0.0{suffix}"
                    ), {"name": "esm.sh/@scope/pkg", "version": "1.0.0",
                        "baseUrl": "https://esm.sh/@scope/pkg@1.0.0/"})
        for path in ("@scope/pkg", "@scope/pkg@/mod.js"):
            with self.subTest(path=path):
                self.assertIsNone(sbom.deno_module_identity(f"https://esm.sh/{path}"))

    def test_deno_deduplication(self):
        lock = {"version": "5", "remote": {
            f"https://deno.land/std@0.208.0/{name}": "digest"
            for name in ("path/mod.ts", "assert/mod.ts", "fmt/colors.ts")
        }}
        self.assertEqual(sbom.parse_deno_lock_components(lock), [{
            "type": "library", "name": "deno.land/std", "version": "0.208.0",
            "bom-ref": "deno.land/std@0.208.0",
            "externalReferences": [{"type": "distribution", "url": "https://deno.land/std@0.208.0/"}],
        }])

    def test_missing_deno_remote(self):
        self.assertEqual(sbom.parse_deno_lock_components({"version": "5"}), [])
        self.assertEqual(sbom.parse_deno_lock_components({}), [])

    def test_distinct_deno_versions(self):
        components = sbom.parse_deno_lock_components({"remote": {
            "https://deno.land/x/widget@0.208.0/path/mod.ts": "a",
            "https://deno.land/x/widget@0.224.0/path/mod.ts": "b",
        }})
        self.assertEqual(len(components), 2)
        self.assertEqual(sorted(c["version"] for c in components), ["0.208.0", "0.224.0"])

    def test_sri_base64_to_hex(self):
        digest = sbom.sri_to_hash("sha384-ywB1P0WjXou1oD4KJBQYLZUNn5JqQGyG/uXFxkEfBs9ZHmJ6m0Yei5pjQI7+vIxL")
        self.assertEqual(digest["alg"], "SHA-384")
        self.assertEqual(len(digest["content"]), 96)
        self.assertTrue(all(char in "0123456789abcdef" for char in digest["content"]))
        for algorithm in ("sha256", "sha384", "sha512"):
            self.assertEqual(sbom.sri_to_hash(f"{algorithm}-YWJj ignored-token"), {
                "alg": {"sha256": "SHA-256", "sha384": "SHA-384", "sha512": "SHA-512"}[algorithm],
                "content": "616263",
            })

    def test_invalid_sri(self):
        for text in ("md5-deadbeef", "", "sha256-!", "sha384-A", "sha512-YWJj="):
            self.assertIsNone(sbom.sri_to_hash(text), text)

    def test_jsdelivr_identity(self):
        self.assertEqual(sbom.cdn_url_identity(
            "https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css"
        ), {"name": "bootstrap", "version": "5.3.3"})

    def test_scoped_jsdelivr_identity(self):
        self.assertEqual(sbom.cdn_url_identity(
            "https://cdn.jsdelivr.net/npm/@scope/widget@2.0.0/dist/w.js"
        ), {"name": "@scope/widget", "version": "2.0.0"})

    def test_cdnjs_and_unpkg(self):
        self.assertEqual(sbom.cdn_url_identity(
            "https://cdnjs.cloudflare.com/ajax/libs/chart.js/4.5.0/chart.umd.min.js"
        ), {"name": "chart.js", "version": "4.5.0"})
        self.assertEqual(sbom.cdn_url_identity("https://unpkg.com/dayjs@1.11.0/dayjs.min.js"),
                         {"name": "dayjs", "version": "1.11.0"})

    def test_non_cdn_url(self):
        self.assertIsNone(sbom.cdn_url_identity("https://example.com/app.js"))

    def test_cdn_identity_with_at_in_asset_path(self):
        for host in ("cdn.jsdelivr.net/npm", "unpkg.com"):
            for package, version, asset in (
                ("widget", "1.0.0", "img/logo@2x.png"),
                ("@scope/widget", "2.0.0", "w@2.js"),
            ):
                with self.subTest(host=host, package=package):
                    self.assertEqual(sbom.cdn_url_identity(
                        f"https://{host}/{package}@{version}/{asset}"
                    ), {"name": package, "version": version})
                for tail in ("", "@/mod.js"):
                    with self.subTest(host=host, package=package, tail=tail):
                        self.assertIsNone(sbom.cdn_url_identity(f"https://{host}/{package}{tail}"))

    def test_document_keeps_scoped_modules_and_at_asset_paths(self):
        document = sbom.build_sbom({
            "application": {"name": "app", "version": "1"},
            "timestamp": "2026-06-12T00:00:00.000Z",
            "denoLock": {"remote": {"https://esm.sh/@scope/pkg@1.0.0/mod.js": "digest"}},
            "cdnSources": [
                '<link href="https://cdn.jsdelivr.net/npm/widget@1.0.0/img/logo@2x.png" integrity="sha256-YWJj">',
                '"https://unpkg.com/@scope/widget@2.0.0/w@2.js"',
            ],
        })
        self.assertEqual(document["components"], [
            {"type": "library", "name": "esm.sh/@scope/pkg", "version": "1.0.0",
             "bom-ref": "esm.sh/@scope/pkg@1.0.0", "externalReferences": [
                 {"type": "distribution", "url": "https://esm.sh/@scope/pkg@1.0.0/"}]},
            {"type": "library", "name": "@scope/widget", "version": "2.0.0",
             "purl": "pkg:npm/@scope/widget@2.0.0", "bom-ref": "pkg:npm/@scope/widget@2.0.0"},
            {"type": "library", "name": "widget", "version": "1.0.0",
             "purl": "pkg:npm/widget@1.0.0", "bom-ref": "pkg:npm/widget@1.0.0",
             "hashes": [{"alg": "SHA-256", "content": "616263"}]},
        ])

    def test_tag_integrity(self):
        components = sbom.parse_cdn_components(f'''
            <link rel="stylesheet"
              href="https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css"
              integrity="{BOOTSTRAP_SRI}" crossorigin="anonymous">
            <script src="https://cdn.jsdelivr.net/npm/chart.js@4.5.0/dist/chart.umd.min.js"
              integrity="{CHART_SRI}"></script>
        ''')
        self.assertEqual(len(components), 2)
        bootstrap = next(c for c in components if c["name"] == "bootstrap")
        self.assertEqual(bootstrap["version"], "5.3.3")
        self.assertEqual(bootstrap["purl"], "pkg:npm/bootstrap@5.3.3")
        self.assertEqual(bootstrap["hashes"][0]["alg"], "SHA-384")
        self.assertEqual(len(bootstrap["hashes"][0]["content"]), 96)
        self.assertTrue(all(char in "0123456789abcdef" for char in bootstrap["hashes"][0]["content"]))

    def test_bare_urls(self):
        components = sbom.parse_cdn_components('''const ASSETS = [
          "https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css", "/index.html"
        ];''')
        self.assertEqual(len(components), 1)
        self.assertEqual(components[0]["name"], "bootstrap")
        self.assertEqual(components[0]["version"], "5.3.3")

    def test_merge_prefers_hashes(self):
        bare = {"type": "library", "name": "bootstrap", "version": "5.3.3",
                "purl": "pkg:npm/bootstrap@5.3.3", "bom-ref": "pkg:npm/bootstrap@5.3.3"}
        hashed = {**bare, "hashes": [{"alg": "SHA-384", "content": "abc"}]}
        self.assertEqual(sbom.merge_components([bare], [hashed]), [hashed])
        self.assertEqual(sbom.merge_components([hashed], [bare]), [hashed])

    def test_version_constant(self):
        self.assertEqual(sbom.extract_version('const VERSION = "1.0.110";'), "1.0.110")
        self.assertEqual(sbom.extract_version("const VERSION = '2.3.4';"), "2.3.4")

    def test_version_fallback(self):
        self.assertEqual(sbom.extract_version("no version here", "0.0.0"), "0.0.0")

    def test_cyclonedx_document(self):
        document = sbom.build_sbom({
            "application": {"name": "grq-fx-validation-dashboard", "version": "1.0.110"},
            "denoLock": {"remote": {
                "https://deno.land/std@0.208.0/path/mod.ts": "a",
                "https://deno.land/std@0.208.0/assert/mod.ts": "b",
            }},
            "cdnSources": [f'<script src="https://cdn.jsdelivr.net/npm/chart.js@4.5.0/x.js" integrity="{CHART_SRI}"></script>'],
            "timestamp": "2026-06-12T00:00:00.000Z",
        })
        self.assertEqual(document["bomFormat"], "CycloneDX")
        self.assertEqual(document["specVersion"], "1.5")
        self.assertEqual(document["version"], 1)
        self.assertEqual(document["metadata"]["timestamp"], "2026-06-12T00:00:00.000Z")
        self.assertEqual(document["metadata"]["component"], {
            "type": "application", "name": "grq-fx-validation-dashboard",
            "version": "1.0.110", "bom-ref": "grq-fx-validation-dashboard@1.0.110",
        })
        self.assertIn("gen-sbom.py", [t["name"] for t in document["metadata"]["tools"]])
        self.assertEqual(len(document["components"]), 2)
        self.assertEqual(sorted(c["name"] for c in document["components"]), ["chart.js", "deno.land/std"])
        for component in document["components"]:
            self.assertIsInstance(component["bom-ref"], str)
            self.assertGreater(len(component["bom-ref"]), 0)

    def test_deterministic_ordering(self):
        options = {"application": {"name": "app", "version": "1"}, "denoLock": {"remote": {
            "https://deno.land/std@0.208.0/path/mod.ts": "a",
        }}, "cdnSources": [
            '<script src="https://cdn.jsdelivr.net/npm/chart.js@4.5.0/x.js"></script>',
            '<link href="https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/x.css">',
        ], "timestamp": "2026-06-12T00:00:00.000Z"}
        first = sbom.build_sbom(options)
        second = sbom.build_sbom({**options, "cdnSources": list(reversed(options["cdnSources"]))})
        self.assertEqual(first, second)
        self.assertEqual([c["bom-ref"] for c in first["components"]], [
            "deno.land/std@0.208.0", "pkg:npm/bootstrap@5.3.3", "pkg:npm/chart.js@4.5.0",
        ])

    def test_long_non_cdn_url(self):
        self.assertEqual(sbom.parse_cdn_components('https://' + 'a' * 60000 + '"'), [])
        self.assertEqual(sbom.parse_cdn_components('"https://unpkg.com/widget@1.0.0/a.js"')[0]["name"], "widget")

    def test_actual_cli_output(self):
        with tempfile.TemporaryDirectory(prefix="sbom-cli-") as directory:
            root = Path(directory)
            (root / "docs").mkdir()
            (root / "deno.lock").write_text('{"remote": {}}', encoding="utf-8")
            (root / "docs/index.js").write_text('const VERSION = "8.7.6";', encoding="utf-8")
            (root / "docs/index.html").write_text(
                '<link href="https://unpkg.com/widget@1.2.3/a.css" integrity="sha256-YWJj">', encoding="utf-8")
            (root / "docs/sw.js").write_text('"https://unpkg.com/widget@1.2.3/a.css"', encoding="utf-8")
            result = subprocess.run([sys.executable, "-B", str(SCRIPT), "--root", str(root)],
                                    cwd=root, stdin=subprocess.DEVNULL, capture_output=True,
                                    text=True, timeout=10)
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertIn("1 components (application 8.7.6)", result.stdout)
            document = json.loads((root / "sbom.cdx.json").read_text(encoding="utf-8"))
            self.assertEqual(document["metadata"]["component"]["version"], "8.7.6")
            self.assertIsNotNone(datetime.fromisoformat(document["metadata"]["timestamp"].replace("Z", "+00:00")).tzinfo)
            self.assertEqual(document["components"], [{"type": "library", "name": "widget",
                "version": "1.2.3", "purl": "pkg:npm/widget@1.2.3", "bom-ref": "pkg:npm/widget@1.2.3",
                "hashes": [{"alg": "SHA-256", "content": "616263"}]}])


if __name__ == "__main__":
    unittest.main()
