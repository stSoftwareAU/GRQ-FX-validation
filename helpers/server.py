#!/usr/bin/env python3
"""Loopback-only static dashboard server, implemented with the standard library."""

import argparse
import base64
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import re
from urllib.parse import unquote


DOCS_ROOT = str((Path.cwd() / "docs").resolve())
MIME_TYPES = {
    ".html": "text/html", ".css": "text/css", ".js": "application/javascript",
    ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg", ".gif": "image/gif", ".svg": "image/svg+xml",
    ".ico": "image/x-icon", ".csv": "text/csv", ".tsv": "text/tab-separated-values",
    ".txt": "text/plain", ".xml": "application/xml", ".pdf": "application/pdf",
}


def get_mime_type(filename: str) -> str:
    return MIME_TYPES.get(Path(filename).suffix.lower(), "application/octet-stream")


def get_file_path(url: str) -> str | None:
    encoded = url[1:]
    if re.search(r"%(?![0-9a-fA-F]{2})", encoded):
        return None
    try:
        decoded = unquote(encoded, errors="strict")
    except UnicodeDecodeError:
        return None
    if "\0" in decoded or Path(decoded).is_absolute():
        return None
    if decoded in ("", "/", "docs", "docs/"):
        decoded = "index.html"
    elif decoded.startswith("docs/"):
        decoded = decoded[5:]
    root = Path(DOCS_ROOT)
    try:
        target = (root / decoded).resolve()
        relative = target.relative_to(root)
    except (ValueError, OSError, RuntimeError):
        return None
    if str(relative).startswith(".."):
        return None
    return str(root / "index.html" if target == root else target)


def read_response(path: str) -> tuple[int, dict, bytes]:
    filename = get_file_path(path)
    if filename is None:
        return 404, {}, b"Not Found"
    try:
        target = Path(filename)
        if not target.is_file():
            return 404, {}, b"Not Found"
        body = target.read_bytes()
    except FileNotFoundError:
        return 404, {}, b"File Not Found"
    except OSError:
        return 500, {}, b"Internal Server Error"
    return 200, {
        "Content-Type": get_mime_type(filename),
        "Cache-Control": "no-cache, no-store, must-revalidate",
        "Pragma": "no-cache",
        "Expires": "0",
    }, body


def handle_request(path: str) -> dict:
    """Serialisable response for the temporary TypeScript assertion adapter."""
    status, headers, body = read_response(path)
    return {"status": status, "headers": headers, "body": base64.b64encode(body).decode("ascii")}


class Handler(BaseHTTPRequestHandler):
    def do_GET(self) -> None:
        self.serve_file(include_body=True)

    def do_HEAD(self) -> None:
        self.serve_file(include_body=False)

    def serve_file(self, include_body: bool) -> None:
        path = self.path.split("?", 1)[0].split("#", 1)[0]
        status, headers, body = read_response(path)
        self.send_response(status)
        for name, value in headers.items():
            self.send_header(name, value)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if include_body:
            self.wfile.write(body)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("port", nargs="?", type=int, default=8000)
    args = parser.parse_args()
    with ThreadingHTTPServer(("127.0.0.1", args.port), Handler) as server:
        # Report the actual bind address, including the allocated port for port 0.
        print(json.dumps({"hostname": server.server_address[0], "port": server.server_address[1]}), flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
