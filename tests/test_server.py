"""Retained path-resolution/response assertions from server-path-traversal.test.ts."""

from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from helpers import server


class ServerPathTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory(prefix="server-path-")
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name).resolve()
        self.docs = self.root / "docs"
        self.docs.mkdir()
        (self.docs / "index.html").write_bytes(b"fixture dashboard")
        (self.root / "outside.txt").write_bytes(b"import root:/bin/private sentinel")
        patcher = patch.object(server, "DOCS_ROOT", str(self.docs))
        patcher.start()
        self.addCleanup(patcher.stop)

    def file_path(self, target):
        resolved = server.resolve_request(target)
        return resolved[0] if resolved else None

    def test_root_maps_to_index(self):
        self.assertEqual(self.file_path("/"), str(self.docs / "index.html"))

    def test_empty_path_maps_to_index(self):
        self.assertEqual(self.file_path(""), str(self.docs / "index.html"))

    def test_docs_prefix_stripped(self):
        self.assertEqual(self.file_path("/docs/list.html"), str(self.docs / "list.html"))

    def test_nested_data_path(self):
        self.assertEqual(self.file_path("/2025-07-27/predictions.json"), str(self.docs / "2025-07-27/predictions.json"))

    def test_parent_traversal_refused(self):
        for target in ["/../helpers/server.py", "/../../etc/passwd", "/docs/../helpers/server.py"]:
            self.assertIsNone(self.file_path(target))
        self.assertEqual(self.file_path("/index.html"), str(self.docs / "index.html"))

    def test_encoded_parent_traversal_refused(self):
        self.assertIsNone(self.file_path("/%2e%2e/%2e%2e/etc/passwd"))
        self.assertIsNone(self.file_path("/%2e%2e%2fhelpers/server.py"))
        self.assertEqual(self.file_path("/%69ndex.html"), str(self.docs / "index.html"))

    def test_absolute_paths_refused(self):
        self.assertIsNone(self.file_path("//etc/passwd"))
        self.assertIsNone(self.file_path("/%2fetc/passwd"))
        self.assertEqual(self.file_path("/index.html"), str(self.docs / "index.html"))

    def test_null_byte_refused(self):
        self.assertIsNone(self.file_path("/index.html%00.png"))
        self.assertEqual(self.file_path("/index.html"), str(self.docs / "index.html"))

    def test_paths_contained(self):
        for target in ["/", "/index.html", "/docs/list.html", "/2025-07-27/predictions.json"]:
            result = self.file_path(target)
            self.assertIsNotNone(result)
            self.assertTrue(Path(result).is_relative_to(self.docs))

    def test_response_refuses_traversal_without_leaks(self):
        for target in ["/../helpers/server.py", "/../../etc/passwd", "/docs/../helpers/server.py",
                       "/%2e%2e/%2e%2e/etc/passwd", "/%2e%2e%2fhelpers/server.py", "//etc/passwd",
                       "/%2fetc/passwd", "/index.html%00.png", "/../outside.txt"]:
            status, _, body = server.read_response(target)
            self.assertEqual(status, 404, target)
            self.assertNotIn(b"import", body, target)
            self.assertNotIn(b"root:", body, target)
            self.assertNotIn(b"/bin/", body, target)
            self.assertNotIn(b"private sentinel", body, target)
        self.assertEqual(server.read_response("/")[::2], (200, b"fixture dashboard"))
