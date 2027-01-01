"""Server contracts migrated from server-path-traversal.test.ts.

ServerCliTests additionally drives the real Python process and Bash launcher.
"""

from contextlib import contextmanager, redirect_stderr
import http.client
import io
import os
from pathlib import Path
import select
import signal
import socket
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch
from urllib.parse import urlsplit

from helpers import server

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "helpers/server.py"
LAUNCHER = ROOT / "helpers/server.sh"
TRAVERSALS = (
    "/../helpers/server.ts", "/../../etc/passwd", "/docs/../helpers/server.ts",
    "/%2e%2e/%2e%2e/etc/passwd", "/%2e%2e%2fhelpers/server.ts",
    "//etc/passwd", "/%2fetc/passwd", "/index.html%00.png",
)


class ServerFixture(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix="server-contract-")
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name).resolve()
        self.docs = self.root / "docs"
        self.docs.mkdir()
        (self.docs / "index.html").write_text("<h1>dashboard</h1>", encoding="utf-8")
        (self.docs / "directory").mkdir()
        (self.root / "helpers").mkdir()
        (self.root / "helpers/server.ts").write_text("import fixture\nroot:/bin/", encoding="utf-8")


class ServerTests(ServerFixture):
    def test_root_url(self):
        self.assertEqual(server.get_file_path("/", self.docs), self.docs / "index.html")

    def test_empty_path(self):
        self.assertEqual(server.get_file_path("", self.docs), self.docs / "index.html")

    def test_docs_prefix(self):
        self.assertEqual(server.get_file_path("/docs/list.html", self.docs), self.docs / "list.html")

    def test_nested_data(self):
        self.assertEqual(server.get_file_path("/2025-07-27/predictions.json", self.docs),
                         self.docs / "2025-07-27/predictions.json")

    def test_parent_traversal(self):
        for target in ("/../helpers/server.ts", "/../../etc/passwd", "/docs/../helpers/server.ts"):
            self.assertIsNone(server.get_file_path(target, self.docs), target)
        self.assertEqual(server.get_file_path("/index.html", self.docs), self.docs / "index.html")

    def test_encoded_traversal(self):
        for target in ("/%2e%2e/%2e%2e/etc/passwd", "/%2e%2e%2fhelpers/server.ts"):
            self.assertIsNone(server.get_file_path(target, self.docs), target)

    def test_absolute_paths(self):
        for target in ("//etc/passwd", "/%2fetc/passwd"):
            self.assertIsNone(server.get_file_path(target, self.docs), target)

    def test_null_bytes(self):
        self.assertIsNone(server.get_file_path("/index.html%00.png", self.docs))

    def test_containment(self):
        for target in ("/", "/index.html", "/docs/list.html", "/2025-07-27/predictions.json"):
            path = server.get_file_path(target, self.docs)
            self.assertIsNotNone(path, target)
            self.assertTrue(path.is_relative_to(self.docs), target)

    def test_handler_refusals_do_not_leak_contents(self):
        for target in TRAVERSALS:
            status, headers, body = server.handle_request(target, self.docs)
            self.assertEqual(status, 404, target)
            self.assertEqual(body, b"Not Found", target)
            self.assertNotIn(b"import", body)
            self.assertNotIn(b"root:", body)
            self.assertNotIn(b"/bin/", body)
            self.assertEqual(headers["Content-Type"], "text/plain;charset=UTF-8")
        self.assertEqual(server.handle_request("/index.html", self.docs)[2], b"<h1>dashboard</h1>")

    def test_malformed_encoding(self):
        for target in ("/%", "/%GG", "/%C0%AF", "/%FF", "/index.html%00.png"):
            self.assertIsNone(server.get_file_path(target, self.docs), target)
        self.assertEqual(server.get_file_path("/index.html", self.docs), self.docs / "index.html")

    def test_nonpaths_and_backslashes_are_refused(self):
        for target in ("index.html", "http://example.invalid/index.html", "/..\\outside.txt", "/bad\0file"):
            self.assertIsNone(server.get_file_path(target, self.docs), target)
            self.assertEqual(server.handle_request(target, self.docs)[0], 404)
        self.assertEqual(server.handle_request("/index.html", self.docs)[0], 200)

    def test_encoded_asset_and_normalised_root(self):
        (self.docs / "a space.txt").write_text("encoded asset", encoding="utf-8")
        self.assertEqual(server.handle_request("/a%20space.txt", self.docs), (200, {
            "Content-Type": "text/plain", "Cache-Control": "no-cache, no-store, must-revalidate",
            "Pragma": "no-cache", "Expires": "0",
        }, b"encoded asset"))
        for target in ("/directory/..", "/."):
            with self.subTest(target=target):
                self.assertEqual(server.get_file_path(target, self.docs), self.docs / "index.html")
                status, headers, body = server.handle_request(target, self.docs)
                self.assertEqual((status, headers["Content-Type"], body),
                                 (200, "text/html", b"<h1>dashboard</h1>"))

    def test_success_cache_headers_and_errors(self):
        status, headers, body = server.handle_request("/index.html", self.docs)
        self.assertEqual(status, 200)
        self.assertEqual(body, b"<h1>dashboard</h1>")
        self.assertEqual(headers, {"Content-Type": "text/html",
            "Cache-Control": "no-cache, no-store, must-revalidate", "Pragma": "no-cache", "Expires": "0"})
        for target, text in (("/missing", b"File Not Found"), ("/directory", b"Not Found"),
                             ("/%GG", b"Not Found")):
            status, headers, body = server.handle_request(target, self.docs)
            self.assertEqual(status, 404)
            self.assertEqual(body, text)
            self.assertNotIn("Cache-Control", headers)

    def test_symlink_escapes_after_full_normalisation(self):
        outside = self.root / "outside"
        outside.mkdir()
        (outside / "secret.txt").write_text("outside fixture", encoding="utf-8")
        (self.docs / "safe.txt").write_text("allowed", encoding="utf-8")
        (self.docs / "link").symlink_to(outside, target_is_directory=True)
        for target in ("/../outside/secret.txt", "/link/secret.txt", "/missing/../link/secret.txt",
                       "/missing/../../outside/secret.txt"):
            self.assertIsNone(server.get_file_path(target, self.docs), target)
            status, _, body = server.handle_request(target, self.docs)
            self.assertEqual((status, body), (404, b"Not Found"), target)
        self.assertEqual(server.get_file_path("/missing/../safe.txt", self.docs), self.docs / "safe.txt")
        self.assertEqual(server.handle_request("/missing/../safe.txt", self.docs)[2], b"allowed")

    def test_generic_read_error(self):
        output = io.StringIO()
        with patch.object(Path, "read_bytes", side_effect=PermissionError("fixture denied")), redirect_stderr(output):
            status, headers, body = server.handle_request("/index.html", self.docs)
        self.assertEqual(status, 500)
        self.assertEqual(body, b"Internal Server Error")
        self.assertEqual(headers["Content-Type"], "text/plain;charset=UTF-8")
        self.assertIn("fixture denied", output.getvalue())
        self.assertNotIn(b"fixture denied", body)
        self.assertEqual(server.handle_request("/index.html", self.docs)[0], 200)

    def test_mime_types(self):
        expected = {"html": "text/html", "css": "text/css", "js": "application/javascript",
            "json": "application/json", "png": "image/png", "jpg": "image/jpeg",
            "jpeg": "image/jpeg", "gif": "image/gif", "svg": "image/svg+xml", "ico": "image/x-icon",
            "csv": "text/csv", "tsv": "text/tab-separated-values", "txt": "text/plain",
            "xml": "application/xml", "pdf": "application/pdf"}
        for extension, mime in expected.items():
            self.assertEqual(server.get_mime_type(f"asset.{extension}"), mime)
            self.assertEqual(server.get_mime_type(f"ASSET.{extension.upper()}"), mime)
        self.assertEqual(server.get_mime_type("unknown"), "application/octet-stream")


class ServerCliTests(ServerFixture):
    @contextmanager
    def running(self, command=None):
        if command is None:
            command = [sys.executable, "-B", str(SCRIPT), "0", "--root", str(self.docs)]
        child = subprocess.Popen(command, cwd=self.root, stdin=subprocess.DEVNULL,
                                 stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                 text=True, start_new_session=True)
        try:
            readable, _, _ = select.select([child.stdout], [], [], 5)
            self.assertTrue(readable, "server did not report startup")
            line = child.stdout.readline().strip()
            self.assertTrue(line.startswith("Serving http://"), line)
            address = urlsplit(line.removeprefix("Serving "))
            self.assertEqual(address.hostname, "127.0.0.1")
            yield address
        finally:
            if child.poll() is None:
                os.killpg(child.pid, signal.SIGTERM)
            try:
                child.communicate(timeout=5)
            except subprocess.TimeoutExpired:
                os.killpg(child.pid, signal.SIGKILL)
                child.communicate(timeout=5)
                raise

    def request(self, address, target, method="GET"):
        connection = http.client.HTTPConnection(address.hostname, address.port, timeout=3)
        try:
            connection.request(method, target)
            response = connection.getresponse()
            return response.status, dict(response.getheaders()), response.read()
        finally:
            connection.close()

    def test_loopback_wire_refusals(self):
        with self.running() as address:
            for target in TRAVERSALS + ("/%", "/%GG", "/%FF"):
                status, _, body = self.request(address, target)
                self.assertEqual(status, 404, target)
                self.assertEqual(body, b"Not Found", target)
                self.assertNotIn(b"root:", body)
                self.assertNotIn(b"/bin/", body)
            self.assertEqual(self.request(address, "/index.html")[2], b"<h1>dashboard</h1>")

    def test_css_symlink_content_type_and_routes(self):
        content = b"body { display: block; }"
        (self.docs / "asset-content").write_bytes(content)
        (self.docs / "styles.css").symlink_to("asset-content")
        with self.running() as address:
            for target in ("/", "/docs", "/docs/", "/index.html"):
                status, headers, body = self.request(address, target)
                self.assertEqual(status, 200)
                self.assertEqual(headers["Content-Type"], "text/html")
                self.assertEqual(body, b"<h1>dashboard</h1>")
            status, headers, body = self.request(address, "/styles.css?build=1")
            self.assertEqual(status, 200)
            self.assertEqual(headers["Content-Type"], "text/css")
            self.assertEqual(body, content)
            self.assertEqual(headers["Cache-Control"], "no-cache, no-store, must-revalidate")
            self.assertEqual(headers["Pragma"], "no-cache")
            self.assertEqual(headers["Expires"], "0")
            for target, text in (("/missing", b"File Not Found"), ("/directory", b"Not Found"),
                                 ("/%GG", b"Not Found")):
                status, _, body = self.request(address, target)
                self.assertEqual((status, body), (404, text))

    def test_wire_symlink_escape(self):
        outside = self.root / "outside"
        outside.mkdir()
        (outside / "file.txt").write_text("outside fixture", encoding="utf-8")
        (self.docs / "link").symlink_to(outside, target_is_directory=True)
        with self.running() as address:
            for target in ("/link/file.txt", "/missing/../link/file.txt"):
                status, _, body = self.request(address, target)
                self.assertEqual((status, body), (404, b"Not Found"))
            self.assertEqual(self.request(address, "/index.html")[0], 200)

    def test_head_and_other_methods(self):
        with self.running() as address:
            status, headers, body = self.request(address, "/index.html", "HEAD")
            self.assertEqual(status, 200)
            self.assertEqual(headers["Content-Type"], "text/html")
            self.assertEqual(int(headers["Content-Length"]), len(b"<h1>dashboard</h1>"))
            self.assertEqual(body, b"")
            for method in ("POST", "PUT", "PATCH", "DELETE", "OPTIONS"):
                self.assertEqual(self.request(address, "/index.html", method)[2], b"<h1>dashboard</h1>")

    def test_real_launcher_from_another_directory(self):
        with self.running(["bash", str(LAUNCHER), "0"]) as address:
            status, headers, body = self.request(address, "/index.html")
            self.assertEqual(status, 200)
            self.assertEqual(headers["Content-Type"], "text/html")
            self.assertEqual(body, (ROOT / "docs/index.html").read_bytes())
            self.assertEqual(headers["Cache-Control"], "no-cache, no-store, must-revalidate")
        with self.assertRaises(ConnectionRefusedError):
            self.request(address, "/index.html")

    def test_invalid_ports_fail_visibly(self):
        for port, message in {
            "-1": "port must be between 0 and 65535",
            "65536": "port must be between 0 and 65535",
            "invalid": "invalid int value",
        }.items():
            result = subprocess.run([sys.executable, "-B", str(SCRIPT), port],
                                    stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=5)
            self.assertEqual(result.returncode, 2)
            self.assertIn(message, result.stderr)
            self.assertIn("error:", result.stderr)
        with self.running() as address:
            self.assertEqual(self.request(address, "/index.html")[0], 200)

    def test_bind_failure_names_the_cause(self):
        with socket.socket() as listener:
            listener.bind(("127.0.0.1", 0))
            listener.listen()
            result = subprocess.run([sys.executable, "-B", str(SCRIPT), str(listener.getsockname()[1])],
                                    stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=5)
        self.assertEqual(result.returncode, 1)
        self.assertIn("[server] Failed:", result.stderr)
        self.assertIn("Address already in use", result.stderr)


if __name__ == "__main__":
    unittest.main()
