"""SBOM contracts migrated from gen-sbom.test.ts, without a transport bridge."""

import unittest

from scripts.gen_sbom import (
    build_sbom, cdn_url_identity, deno_module_identity, extract_version,
    merge_components, parse_cdn_components, parse_deno_lock_components, sri_to_hash,
)

SRI = "sha384-ywB1P0WjXou1oD4KJBQYLZUNn5JqQGyG/uXFxkEfBs9ZHmJ6m0Yei5pjQI7+vIxL"
HTML = '''
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css"
 integrity="sha384-QWTKZyjpPEjISv5WaRU9OFeRpok6YctnYmDr5pNlyT2bRjXh0JMhjY6hW+ALEwIH" crossorigin="anonymous">
<script src="https://cdn.jsdelivr.net/npm/chart.js@4.5.0/dist/chart.umd.min.js"
 integrity="sha384-XcdcwHqIPULERb2yDEM4R0XaQKU3YnDsrTmjACBZyfdVVqjh6xQ4/DCMd7XLcA6Y"></script>
'''
LOCK = {"version": "5", "remote": {
    "https://deno.land/std@0.208.0/path/mod.ts": "aaa",
    "https://deno.land/std@0.208.0/assert/mod.ts": "bbb",
    "https://deno.land/std@0.208.0/fmt/colors.ts": "ccc",
}}


class SbomTests(unittest.TestCase):
    def test_std_identity(self):
        identity = deno_module_identity("https://deno.land/std@0.208.0/path/mod.ts")
        self.assertIsNotNone(identity)
        self.assertEqual(identity["name"], "deno.land/std")
        self.assertEqual(identity["version"], "0.208.0")
        self.assertEqual(identity["baseUrl"], "https://deno.land/std@0.208.0/")

    def test_multi_segment_identity(self):
        identity = deno_module_identity("https://deno.land/x/foo@1.2.3/lib/mod.ts")
        self.assertIsNotNone(identity)
        self.assertEqual(identity["name"], "deno.land/x/foo")
        self.assertEqual(identity["version"], "1.2.3")

    def test_unversioned_url(self):
        self.assertIsNone(deno_module_identity("https://example.com/no/version.ts"))

    def test_collapses_lock_entries(self):
        components = parse_deno_lock_components(LOCK)
        self.assertEqual(len(components), 1)
        std = components[0]
        self.assertEqual(std["type"], "library")
        self.assertEqual(std["name"], "deno.land/std")
        self.assertEqual(std["version"], "0.208.0")
        self.assertEqual(std["bom-ref"], "deno.land/std@0.208.0")
        self.assertIn("externalReferences", std)
        self.assertEqual(std["externalReferences"][0]["url"], "https://deno.land/std@0.208.0/")

    def test_missing_remote(self):
        self.assertEqual(parse_deno_lock_components({"version": "5"}), [])
        self.assertEqual(parse_deno_lock_components({}), [])

    def test_distinct_versions(self):
        components = parse_deno_lock_components({"remote": {
            "https://deno.land/x/widget@0.208.0/path/mod.ts": "a",
            "https://deno.land/x/widget@0.224.0/path/mod.ts": "b",
        }})
        self.assertEqual(len(components), 2)
        self.assertEqual(sorted(c["version"] for c in components), ["0.208.0", "0.224.0"])

    def test_sri_hex_conversion(self):
        digest = sri_to_hash(SRI)
        self.assertIsNotNone(digest)
        self.assertEqual(digest["alg"], "SHA-384")
        self.assertEqual(len(digest["content"]), 96)
        self.assertRegex(digest["content"], r"^[0-9a-f]+$")
        self.assertEqual(sri_to_hash("sha384-YWJj"), {"alg": "SHA-384", "content": "616263"})

    def test_unknown_sri(self):
        self.assertIsNone(sri_to_hash("md5-deadbeef"))
        self.assertIsNone(sri_to_hash(""))

    def test_jsdelivr(self):
        identity = cdn_url_identity("https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css")
        self.assertIsNotNone(identity)
        self.assertEqual(identity["name"], "bootstrap")
        self.assertEqual(identity["version"], "5.3.3")

    def test_scoped_jsdelivr(self):
        identity = cdn_url_identity("https://cdn.jsdelivr.net/npm/@scope/widget@2.0.0/dist/w.js")
        self.assertIsNotNone(identity)
        self.assertEqual(identity["name"], "@scope/widget")
        self.assertEqual(identity["version"], "2.0.0")

    def test_cdnjs_and_unpkg(self):
        cdnjs = cdn_url_identity("https://cdnjs.cloudflare.com/ajax/libs/chart.js/4.5.0/chart.umd.min.js")
        self.assertEqual(cdnjs["name"], "chart.js")
        self.assertEqual(cdnjs["version"], "4.5.0")
        unpkg = cdn_url_identity("https://unpkg.com/dayjs@1.11.0/dayjs.min.js")
        self.assertEqual(unpkg["name"], "dayjs")
        self.assertEqual(unpkg["version"], "1.11.0")

    def test_non_cdn(self):
        self.assertIsNone(cdn_url_identity("https://example.com/app.js"))

    def test_tag_sri_pairing(self):
        components = parse_cdn_components(HTML)
        self.assertEqual(len(components), 2)
        bootstrap = next(c for c in components if c["name"] == "bootstrap")
        self.assertEqual(bootstrap["version"], "5.3.3")
        self.assertEqual(bootstrap["purl"], "pkg:npm/bootstrap@5.3.3")
        self.assertIn("hashes", bootstrap)
        self.assertEqual(bootstrap["hashes"][0]["alg"], "SHA-384")
        self.assertRegex(bootstrap["hashes"][0]["content"], r"^[0-9a-f]{96}$")

    def test_bare_urls(self):
        components = parse_cdn_components('const ASSETS = ["https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css", "/index.html"];')
        self.assertEqual(len(components), 1)
        self.assertEqual(components[0]["name"], "bootstrap")
        self.assertEqual(components[0]["version"], "5.3.3")

    def test_deduplication_keeps_hashes(self):
        plain = {"type": "library", "name": "bootstrap", "version": "5.3.3",
                 "purl": "pkg:npm/bootstrap@5.3.3", "bom-ref": "pkg:npm/bootstrap@5.3.3"}
        hashed = {**plain, "hashes": [{"alg": "SHA-384", "content": "abc"}]}
        merged = merge_components([plain], [hashed])
        self.assertEqual(len(merged), 1)
        self.assertIn("hashes", merged[0])
        self.assertEqual(merged[0]["hashes"], [{"alg": "SHA-384", "content": "abc"}])
        self.assertEqual(merge_components([hashed], [plain]), [hashed])

    def test_extract_version(self):
        self.assertEqual(extract_version('const VERSION = "1.0.110";'), "1.0.110")
        self.assertEqual(extract_version("const VERSION = '2.3.4';"), "2.3.4")

    def test_extract_fallback(self):
        self.assertEqual(extract_version("no version here", "0.0.0"), "0.0.0")

    def test_cyclonedx_document(self):
        sbom = build_sbom({"application": {"name": "grq-fx-validation-dashboard", "version": "1.0.110"},
                           "denoLock": LOCK, "cdnSources": [HTML[HTML.index('<script'):]],
                           "timestamp": "2026-06-12T00:00:00.000Z"})
        self.assertEqual(sbom["bomFormat"], "CycloneDX")
        self.assertEqual(sbom["specVersion"], "1.5")
        self.assertEqual(sbom["version"], 1)
        self.assertEqual(sbom["metadata"]["timestamp"], "2026-06-12T00:00:00.000Z")
        self.assertEqual(sbom["metadata"]["component"]["name"], "grq-fx-validation-dashboard")
        self.assertEqual(sbom["metadata"]["component"]["version"], "1.0.110")
        self.assertEqual(sbom["metadata"]["component"]["type"], "application")
        self.assertTrue(any(t["name"] == "gen-sbom.py" for t in sbom["metadata"]["tools"]))
        self.assertEqual(len(sbom["components"]), 2)
        self.assertEqual(sorted(c["name"] for c in sbom["components"]), ["chart.js", "deno.land/std"])
        for component in sbom["components"]:
            self.assertIsInstance(component["bom-ref"], str)
            self.assertNotEqual(component["bom-ref"], "")

    def test_deterministic_order(self):
        options = {"application": {"name": "app", "version": "1"}, "denoLock": LOCK,
                   "cdnSources": [HTML], "timestamp": "2026-06-12T00:00:00.000Z"}
        first, second = build_sbom(options), build_sbom(options)
        refs = [c["bom-ref"] for c in first["components"]]
        self.assertEqual(refs, [c["bom-ref"] for c in second["components"]])
        self.assertEqual(refs, sorted(refs))
        self.assertEqual(refs, ["deno.land/std@0.208.0", "pkg:npm/bootstrap@5.3.3", "pkg:npm/chart.js@4.5.0"])

    def test_long_malformed_patterns(self):
        long, blank = "a" * 20000, " " * 20000
        self.assertIsNone(deno_module_identity(f"https://deno.land/{long}!"))
        self.assertIsNone(sri_to_hash(f"sha384-{long}!"))
        for host in ["https://cdn.jsdelivr.net/npm/", "https://cdnjs.cloudflare.com/ajax/libs/", "https://unpkg.com/"]:
            self.assertIsNone(cdn_url_identity(host + long + "!"))
        self.assertEqual(parse_cdn_components("<script " * 2000), [])
        self.assertEqual(parse_cdn_components(f"<script src{blank}!>"), [])
        self.assertNotIn("hashes", parse_cdn_components(f'<script src="https://unpkg.com/dayjs@1.11.0/x.js" integrity{blank}!>')[0])
        self.assertEqual(extract_version(f"const {blank}!"), "0.0.0")
