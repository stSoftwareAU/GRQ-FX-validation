"""Direct response failures that cannot be staged reliably as filesystem modes."""

from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

from helpers import server


class ServerResponseTests(unittest.TestCase):
    def test_read_failure_is_generic_500_with_text_type(self):
        with tempfile.TemporaryDirectory(prefix="server-read-") as temporary:
            root = Path(temporary).resolve()
            (root / "styles.css").write_bytes(b"body {}")
            with patch.object(server, "DOCS_ROOT", str(root)):
                with patch.object(Path, "read_bytes", side_effect=PermissionError("private diagnostic")):
                    status, headers, body = server.read_response("/styles.css")
                self.assertEqual(status, 500)
                self.assertEqual(headers, {"Content-Type": "text/plain;charset=UTF-8"})
                self.assertEqual(body, b"Internal Server Error")
                self.assertNotIn(b"private diagnostic", body)
                self.assertEqual(server.read_response("/styles.css")[::2], (200, b"body {}"))


class ServerCommandValidationTests(unittest.TestCase):
    def test_invalid_ports_fail_before_binding(self):
        script = Path(__file__).resolve().parents[1] / "helpers/server.py"
        for port, cause in [("not-port", "invalid int value"), ("-1", "port must be between 0 and 65535"),
                            ("65536", "port must be between 0 and 65535")]:
            result = subprocess.run([sys.executable, "-B", str(script), port],
                                    stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=5)
            self.assertEqual(result.returncode, 2)
            self.assertIn(cause, result.stderr)
            self.assertEqual(result.stdout, "")
