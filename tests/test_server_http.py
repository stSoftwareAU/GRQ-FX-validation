"""Real HTTP contracts for the dashboard server, with isolated files/processes."""

import http.client
import json
from pathlib import Path
import select
import shutil
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]


class ServerHttpTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory(prefix="dashboard-http-")
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name).resolve()
        self.docs = self.root / "docs"
        self.docs.mkdir()
        (self.docs / "index.html").write_bytes(b"<h1>Fixture dashboard</h1>")
        (self.docs / "asset-content").write_bytes(b"body { color: green; }")
        self.child = subprocess.Popen(
            self.server_command(),
            cwd=self.root, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
            stderr=subprocess.PIPE, text=True,
        )
        self.addCleanup(self.stop_server)
        ready, _, _ = select.select([self.child.stdout], [], [], 10)
        self.assertTrue(ready, "server did not report its bind address")
        line = self.child.stdout.readline()
        self.assertNotEqual(line, "", "server exited before reporting its bind address")
        self.address = json.loads(line)
        self.assertEqual(self.address["hostname"], "127.0.0.1")

    def server_command(self):
        return [sys.executable, "-B", str(ROOT / "helpers/server.py"), "0"]

    def stop_server(self):
        if self.child.poll() is None:
            self.child.terminate()
        try:
            self.child.wait(timeout=5)
        except subprocess.TimeoutExpired:
            self.child.kill()
            self.child.wait(timeout=5)
            self.fail("server did not terminate promptly")
        finally:
            self.child.stdout.close()
            self.child.stderr.close()

    def request(self, target, method="GET"):
        connection = http.client.HTTPConnection("127.0.0.1", self.address["port"], timeout=5)
        try:
            # http.client preserves traversal segments so the server sees them.
            connection.request(method, target)
            response = connection.getresponse()
            return response.status, dict(response.getheaders()), response.read()
        finally:
            connection.close()

    def test_aliases_and_no_cache(self):
        for target in ["/", "/docs", "/docs/", "/index.html", "/docs/index.html", "/?v=1"]:
            with self.subTest(target=target):
                status, headers, body = self.request(target)
                self.assertEqual(status, 200)
                self.assertEqual(body, b"<h1>Fixture dashboard</h1>")
                self.assertEqual(headers["Content-Type"], "text/html")
                self.assertEqual(headers["Cache-Control"], "no-cache, no-store, must-revalidate")
                self.assertEqual(headers["Pragma"], "no-cache")
                self.assertEqual(headers["Expires"], "0")

    def test_mime_types_and_head(self):
        expected = {
            "css": "text/css", "js": "application/javascript", "json": "application/json",
            "png": "image/png", "jpg": "image/jpeg", "jpeg": "image/jpeg",
            "gif": "image/gif", "svg": "image/svg+xml", "ico": "image/x-icon",
            "csv": "text/csv", "tsv": "text/tab-separated-values", "txt": "text/plain",
            "xml": "application/xml", "pdf": "application/pdf", "unknown": "application/octet-stream",
        }
        for extension, mime in expected.items():
            (self.docs / f"asset.{extension.upper()}").write_bytes(b"fixture bytes")
            status, headers, body = self.request(f"/asset.{extension.upper()}")
            self.assertEqual((status, body), (200, b"fixture bytes"))
            self.assertEqual(headers["Content-Type"], mime)
        status, headers, body = self.request("/asset.CSS", method="HEAD")
        self.assertEqual(status, 200)
        self.assertEqual(headers["Content-Type"], "text/css")
        self.assertEqual(int(headers["Content-Length"]), len(b"fixture bytes"))
        self.assertEqual(body, b"")

    def test_missing_file_and_directory_responses(self):
        (self.docs / "directory").mkdir()
        self.assertEqual(self.request("/absent.txt")[::2], (404, b"File Not Found"))
        self.assertEqual(self.request("/absent.txt")[1]["Content-Type"], "text/plain;charset=UTF-8")
        self.assertEqual(self.request("/directory/")[::2], (404, b"Not Found"))
        self.assertEqual(self.request("/")[0], 200)

    def test_traversal_and_encoding_refusals(self):
        (self.root / "outside.txt").write_bytes(b"import root:/bin/private sentinel")
        for target in ["/../outside.txt", "/%2e%2e/outside.txt", "/%2e%2e%2foutside.txt",
                       "/docs/../outside.txt", "/missing/../../outside.txt", "/%2foutside.txt",
                       "/index.html%00.png", "/%", "/%ZZ", "/%FF"]:
            with self.subTest(target=target):
                status, _, body = self.request(target)
                self.assertEqual((status, body), (404, b"Not Found"))
                self.assertNotIn(b"private sentinel", body)
        self.assertEqual(self.request("/missing/../index.html")[::2], (200, b"<h1>Fixture dashboard</h1>"))

    def test_outside_symlink_and_normalised_tail_are_confined(self):
        outside = self.root / "outside"
        outside.mkdir()
        (outside / "secret.txt").write_bytes(b"private symlink sentinel")
        (self.docs / "escape").symlink_to(outside, target_is_directory=True)
        for target in ["/escape/secret.txt", "/missing/../escape/secret.txt", "/docs/missing/../escape/secret.txt"]:
            status, _, body = self.request(target)
            self.assertEqual((status, body), (404, b"Not Found"))
            self.assertNotIn(b"private symlink sentinel", body)
        (self.docs / "inside").symlink_to(self.docs, target_is_directory=True)
        self.assertEqual(self.request("/missing/../inside/index.html")[::2], (200, b"<h1>Fixture dashboard</h1>"))

    def test_in_root_symlink_uses_requested_mime(self):
        (self.docs / "styles.css").symlink_to(self.docs / "asset-content")
        status, headers, body = self.request("/styles.css")
        self.assertEqual(status, 200)
        self.assertEqual(headers["Content-Type"], "text/css")
        self.assertEqual(body, b"body { color: green; }")
        self.assertEqual(self.request("/asset-content")[1]["Content-Type"], "application/octet-stream")

    def test_other_methods_keep_static_responses(self):
        for method in ["POST", "PUT", "PATCH", "DELETE", "OPTIONS"]:
            self.assertEqual(self.request("/index.html", method)[::2], (200, b"<h1>Fixture dashboard</h1>"))

    def test_loopback_refuses_encoded_parent_over_wire(self):
        self.assertEqual(self.address["hostname"], "127.0.0.1")
        status, _, body = self.request("/%2e%2e/%2e%2e/etc/passwd")
        self.assertEqual(status, 404)
        self.assertNotIn(b"root:", body)
        self.assertNotIn(b"/bin/", body)



class LauncherHttpTests(ServerHttpTests):
    def server_command(self):
        helpers = self.root / "helpers"
        helpers.mkdir()
        for name in ["server.sh", "server.py"]:
            shutil.copyfile(ROOT / "helpers" / name, helpers / name)
        return ["bash", str(helpers / "server.sh"), "0"]
