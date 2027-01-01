"""Version guard contracts, migrated from version-bump-guard.test.ts."""

from html.parser import HTMLParser
from pathlib import Path
import unittest
from urllib.parse import parse_qs, unquote, urljoin, urlsplit

from helpers.version_check import (
    APP_SHELL_FILES, app_shell_changes, check_consistency, collect_version_refs,
    evaluate_bump, extract_version_refs, is_app_shell_file, is_valid_semver,
)

ROOT = Path(__file__).resolve().parents[1]


class VersionedLocalAssets(HTMLParser):
    def __init__(self):
        super().__init__()
        self.assets = set()

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "script":
            source = attrs.get("src")
        elif tag == "link" and "stylesheet" in attrs.get("rel", "").lower().split():
            source = attrs.get("href")
        else:
            return
        if not source:
            return
        url = urlsplit(source)
        if url.scheme or url.netloc or "v" not in parse_qs(url.query, keep_blank_values=True):
            return
        self.assets.add("docs" + urljoin("/", unquote(url.path)))


def consistent_fixture(version="9.9.9"):
    return {
        "docs/index.js": f'const VERSION = "{version}";',
        "docs/index.html": (
            f'<link rel="stylesheet" href="styles.css?v={version}">\n'
            f'<script src="safe-card.js?v={version}"></script>\n'
            f'<script src="index.js?v={version}"></script>\n'
            f'v<span id="version">{version}</span>'
        ),
        "docs/sw.js": (
            f'const CACHE_NAME = "grq-fx-v{version}";\n'
            f'const STATIC_CACHE_NAME = "grq-fx-static-v{version}";\n'
            f'const DYNAMIC_CACHE_NAME = "grq-fx-dynamic-v{version}";'
        ),
        "docs/sw-register.js": f'navigator.serviceWorker.register("./sw.js?v={version}")',
    }


class VersionGuardTests(unittest.TestCase):
    def test_semver_accepts_major_minor_patch(self):
        for version in ["1.0.106", "10.20.30"]:
            self.assertTrue(is_valid_semver(version))

    def test_semver_rejects_malformed_versions(self):
        for version in ["1.0", "v1.0.6", "1.0.x", ""]:
            self.assertFalse(is_valid_semver(version))

    def test_recognises_every_shell_file(self):
        for name in APP_SHELL_FILES:
            self.assertTrue(is_app_shell_file(name), name)

    def test_leading_dot_slash(self):
        self.assertTrue(is_app_shell_file("./docs/index.js"))

    def test_non_shell_files_exempt(self):
        for name in ["docs/2025-07-27/predictions.json", "docs/index.json",
                     "docs/manifest.json", "docs/pr-summary-30.md", "README.md",
                     "helpers/server.ts"]:
            self.assertFalse(is_app_shell_file(name), name)

    def test_filters_mixed_changes(self):
        self.assertEqual(app_shell_changes([
            "docs/index.js", "docs/2025-08-01/predictions.json", "README.md", "docs/styles.css",
        ]), ["docs/index.js", "docs/styles.css"])

    def test_live_versioned_assets_are_app_shell_files(self):
        parser = VersionedLocalAssets()
        parser.feed((ROOT / "docs/index.html").read_text(encoding="utf-8"))
        self.assertIn("docs/index.js", parser.assets)
        self.assertEqual(sorted(name for name in parser.assets if not is_app_shell_file(name)), [])

    def test_asset_discovery_ignores_external_urls_and_comments(self):
        parser = VersionedLocalAssets()
        parser.feed('''
            <SCRIPT defer SRC='./index.js?mode=dev&amp;v=1.2.3#main'></SCRIPT>
            <link
                href="/styles.css?v=1.2.3" rel="alternate stylesheet">
            <script src="https://cdn.example/remote.js?v=1.2.3"></script>
            <link rel="stylesheet" href="//cdn.example/remote.css?v=1.2.3">
            <!-- <script src="retired.js?v=1.2.3"></script>
                 <link rel="stylesheet" href="retired.css?v=1.2.3"> -->
            <script src="unversioned.js"></script>
            <link rel="icon" href="icon.png?v=1.2.3">
        ''')
        self.assertEqual(parser.assets, {"docs/index.js", "docs/styles.css"})

    def test_extracts_constant(self):
        refs = extract_version_refs("docs/index.js", 'const VERSION = "1.2.3";')
        self.assertEqual(len(refs), 1)
        self.assertEqual(refs[0]["version"], "1.2.3")

    def test_extracts_queries_and_span(self):
        refs = extract_version_refs("docs/index.html", '<link href="styles.css?v=1.2.3">'
                                    '<script src="safe-card.js?v=1.2.3"></script>'
                                    'v<span id="version">1.2.3</span>')
        self.assertEqual([ref["version"] for ref in refs], ["1.2.3", "1.2.3", "1.2.3"])

    def test_extracts_three_cache_names(self):
        refs = extract_version_refs("docs/sw.js", 'const CACHE_NAME = "grq-fx-v1.2.3";'
                                    'const STATIC_CACHE_NAME = "grq-fx-static-v1.2.3";'
                                    'const DYNAMIC_CACHE_NAME = "grq-fx-dynamic-v1.2.3";')
        self.assertEqual(len(refs), 3)
        for ref in refs:
            self.assertEqual(ref["version"], "1.2.3")

    def test_extracts_registration_query(self):
        refs = extract_version_refs("docs/sw-register.js",
                                    'navigator.serviceWorker.register("./sw.js?v=1.2.3")')
        self.assertEqual(len(refs), 1)
        self.assertEqual(refs[0]["version"], "1.2.3")

    def test_versionless_file(self):
        self.assertEqual(extract_version_refs("docs/styles.css", "body { color: red; }"), [])

    def test_consistent_set(self):
        result = check_consistency(consistent_fixture())
        self.assertTrue(result["consistent"])
        self.assertEqual(result["version"], "9.9.9")
        self.assertEqual(result["mismatches"], [])

    def test_drifting_reference(self):
        files = consistent_fixture()
        files["docs/index.html"] = files["docs/index.html"].replace("styles.css?v=9.9.9", "styles.css?v=9.9.10")
        result = check_consistency(files)
        self.assertFalse(result["consistent"])
        self.assertIsNone(result["version"])
        self.assertEqual(len(result["mismatches"]), 1)
        self.assertIn("styles.css", result["mismatches"][0]["source"])

    def test_no_references(self):
        result = check_consistency({"docs/styles.css": "body{}"})
        self.assertFalse(result["consistent"])
        self.assertIn("No version references", result["message"])

    def test_malformed_reference(self):
        result = check_consistency({"docs/index.js": 'const VERSION = "1.0";'})
        self.assertFalse(result["consistent"])
        self.assertIn("Malformed", result["message"])

    def test_no_shell_change(self):
        result = evaluate_bump([], "9.9.9", check_consistency(consistent_fixture()))
        self.assertTrue(result["ok"])
        self.assertEqual(result["reason"], "no-app-shell-change")

    def test_unchanged_version_refused(self):
        result = evaluate_bump(["docs/index.js"], "9.9.9", check_consistency(consistent_fixture()))
        self.assertFalse(result["ok"])
        self.assertEqual(result["reason"], "not-bumped")
        self.assertIn("docs/index.js", result["message"])
        self.assertIn("9.9.9", result["message"])

    def test_bumped_version_accepted(self):
        result = evaluate_bump(["docs/styles.css"], "9.9.9", check_consistency(consistent_fixture("9.9.10")))
        self.assertTrue(result["ok"])
        self.assertEqual(result["reason"], "bumped")

    def test_safe_html_only_change_requires_version_bump(self):
        result = evaluate_bump(
            app_shell_changes(["docs/safe-html.js"]),
            "9.9.9", check_consistency(consistent_fixture()),
        )
        self.assertEqual(result["reason"], "not-bumped")
        self.assertFalse(result["ok"])
        self.assertIn("docs/safe-html.js", result["message"])
        self.assertIn("PWA version is still 9.9.9", result["message"])

    def test_safe_html_change_with_consistent_bump_accepted(self):
        result = evaluate_bump(
            app_shell_changes(["docs/safe-html.js"]),
            "9.9.9", check_consistency(consistent_fixture("9.9.10")),
        )
        self.assertEqual(result["reason"], "bumped")
        self.assertTrue(result["ok"])

    def test_inconsistent_tree_refused(self):
        files = consistent_fixture("9.9.10")
        files["docs/sw.js"] = files["docs/sw.js"].replace("grq-fx-v9.9.10", "grq-fx-v9.9.9")
        result = evaluate_bump(["docs/sw.js"], "9.9.9", check_consistency(files))
        self.assertFalse(result["ok"])
        self.assertEqual(result["reason"], "inconsistent")

    def test_unavailable_base_version(self):
        result = evaluate_bump(["docs/index.js"], None, check_consistency(consistent_fixture()))
        self.assertTrue(result["ok"])
        self.assertEqual(result["reason"], "no-base-version")

    def test_live_shell_consistent(self):
        files = {name: (ROOT / name).read_text() for name in consistent_fixture()}
        result = check_consistency(files)
        self.assertTrue(result["consistent"], result["message"])
        self.assertGreaterEqual(len(collect_version_refs(files)), 8)

    def test_long_malformed_patterns(self):
        long = "a" * 20000
        self.assertFalse(is_valid_semver("1" * 20000 + ".2.x"))
        for content in ["const " + " " * 20000 + "!", long + ".js?x=1.2.3",
                        '<span id="version">' + " " * 20000 + "!", "grq-fx-" + long + "!"]:
            self.assertEqual(extract_version_refs("hostile", content), [])
