"""Integration checks of the actual generator command in an isolated checkout."""

import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]


class SbomCommandTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory(prefix="sbom-cli-")
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        (self.root / "scripts").mkdir()
        (self.root / "docs").mkdir()
        for name in ["gen-sbom.py", "gen_sbom.py"]:
            shutil.copyfile(ROOT / "scripts" / name, self.root / "scripts" / name)
        shutil.copyfile(ROOT / "deno.lock", self.root / "deno.lock")
        (self.root / "docs/index.js").write_text('const VERSION = "7.8.9";')
        (self.root / "docs/index.html").write_text(
            '<script src="https://unpkg.com/dayjs@1.11.0/x.js" integrity="sha384-YWJj"></script>'
        )
        (self.root / "docs/sw.js").write_text('const ASSETS = ["https://unpkg.com/dayjs@1.11.0/x.js"];')

    def run_generator(self):
        return subprocess.run(
            [sys.executable, "-B", "scripts/gen-sbom.py"], cwd=self.root,
            stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=10,
        )

    def test_command_generates_inventory_and_metadata(self):
        result = self.run_generator()
        self.assertEqual(result.returncode, 0, result.stderr)
        sbom = json.loads((self.root / "sbom.cdx.json").read_text())
        self.assertEqual(sbom["bomFormat"], "CycloneDX")
        self.assertEqual(sbom["specVersion"], "1.5")
        self.assertEqual(sbom["version"], 1)
        self.assertEqual(sbom["metadata"]["component"], {
            "type": "application", "name": "grq-fx-validation-dashboard", "version": "7.8.9",
            "bom-ref": "grq-fx-validation-dashboard@7.8.9",
        })
        self.assertEqual([c["name"] for c in sbom["components"]], ["deno.land/std", "dayjs"])
        self.assertEqual(sbom["components"][1], {
            "type": "library", "name": "dayjs", "version": "1.11.0",
            "purl": "pkg:npm/dayjs@1.11.0", "bom-ref": "pkg:npm/dayjs@1.11.0",
            "hashes": [{"alg": "SHA-384", "content": "616263"}],
        })
        from datetime import datetime
        self.assertIsNotNone(datetime.fromisoformat(sbom["metadata"]["timestamp"].replace("Z", "+00:00")).tzinfo)
        self.assertIn("2 components (application 7.8.9)", result.stdout)

    def test_invalid_lock_fails_with_cause_and_no_artefact(self):
        lock = self.root / "deno.lock"
        valid = lock.read_text()
        lock.write_text("not-json")
        result = self.run_generator()
        self.assertEqual(result.returncode, 1)
        self.assertIn("[gen-sbom] FAIL: Expecting value", result.stderr)
        self.assertFalse((self.root / "sbom.cdx.json").exists())
        lock.write_text(valid)
        self.assertEqual(self.run_generator().returncode, 0)

    def test_unreadable_input_fails_loud(self):
        source = self.root / "docs/index.html"
        source.unlink()
        source.mkdir()
        result = self.run_generator()
        self.assertEqual(result.returncode, 1)
        self.assertIn("[gen-sbom] FAIL:", result.stderr)
        self.assertIn("Is a directory", result.stderr)
        self.assertFalse((self.root / "sbom.cdx.json").exists())
        source.rmdir()
        source.write_text('<script src="https://unpkg.com/dayjs@1.11.0/x.js"></script>')
        self.assertEqual(self.run_generator().returncode, 0)
