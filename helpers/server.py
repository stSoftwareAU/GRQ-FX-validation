#!/usr/bin/env python3
"""Loopback static server for docs/, using only the Python standard library.

Usage: python3 -B helpers/server.py [PORT] [--root DOCS_DIRECTORY]
PORT defaults to 8000; 0 asks the OS for an available port.
"""

import argparse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
import sys
from stat import S_ISREG
from urllib.parse import unquote_to_bytes

DOCS_ROOT = (Path.cwd() / "docs").resolve()
MIME_TYPES = {
    ".html": "text/html", ".css": "text/css", ".js": "application/javascript",
    ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg", ".gif": "image/gif", ".svg": "image/svg+xml",
    ".ico": "image/x-icon", ".csv": "text/csv", ".tsv": "text/tab-separated-values",
    ".txt": "text/plain", ".xml": "application/xml", ".pdf": "application/pdf",
}
CACHE_HEADERS = {"Cache-Control": "no-cache, no-store, must-revalidate",
                 "Pragma": "no-cache", "Expires": "0"}


def get_mime_type(filename: str) -> str:
    return MIME_TYPES.get(Path(filename).suffix.lower(), "application/octet-stream")


def requested_asset(target: str) -> str | None:
    """Decode a request path strictly into the name it asks for under docs/."""
    path = target.partition("?")[0]
    if path and not path.startswith("/"):
        return None
    path = path[1:]
    for index, character in enumerate(path):
        if character == "%" and (len(path[index + 1:index + 3]) != 2 or
                                  any(c not in "0123456789abcdefABCDEF" for c in path[index + 1:index + 3])):
            return None
    try:
        decoded = unquote_to_bytes(path).decode("utf-8", errors="strict")
    except UnicodeError:
        return None
    if "\0" in decoded or "\\" in decoded or decoded.startswith("/"):
        return None
    if decoded in ("", "docs", "docs/"):
        return "index.html"
    if decoded.startswith("docs/"):
        return decoded[5:]
    return decoded


def locate_asset(target: str, docs_root: Path | str = DOCS_ROOT) -> tuple[Path, Path] | None:
    """Normalise the whole path before resolving symlinks and checking bounds.

    Returns the normalised path, whose name owns the MIME type, and the resolved
    file to read.
    """
    name = requested_asset(target)
    if name is None:
        return None
    try:
        root = Path(docs_root).resolve()
        normalised = Path(os.path.abspath(root / name))
        if normalised == root:
            normalised = root / "index.html"
        resolved = normalised.resolve()
        if not resolved.is_relative_to(root):
            return None
        return normalised, resolved
    except (OSError, RuntimeError, ValueError):
        return None


def get_file_path(target: str, docs_root: Path | str = DOCS_ROOT) -> Path | None:
    located = locate_asset(target, docs_root)
    return located[1] if located else None


def error_response(status: int, message: str) -> tuple[int, dict, bytes]:
    return status, {"Content-Type": "text/plain;charset=UTF-8"}, message.encode("utf-8")


def handle_request(target: str, docs_root: Path | str = DOCS_ROOT) -> tuple[int, dict, bytes]:
    located = locate_asset(target, docs_root)
    if located is None:
        return error_response(404, "Not Found")
    normalised, path = located
    try:
        if not S_ISREG(path.stat().st_mode):
            return error_response(404, "Not Found")
        body = path.read_bytes()
    except FileNotFoundError:
        return error_response(404, "File Not Found")
    except OSError as error:
        print(f"[server] Failed to read asset: {error}", file=sys.stderr)
        return error_response(500, "Internal Server Error")
    # The resolved target enforces containment; the normalised name owns MIME.
    return 200, {"Content-Type": get_mime_type(normalised.name), **CACHE_HEADERS}, body


def create_server(port: int = 8000, docs_root: Path | str = DOCS_ROOT) -> ThreadingHTTPServer:
    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            status, headers, body = handle_request(self.requestline.split()[1], docs_root)
            self.send_response(status)
            for key, value in headers.items():
                self.send_header(key, value)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            if self.command != "HEAD":
                self.wfile.write(body)

        do_HEAD = do_GET
        do_POST = do_GET
        do_PUT = do_GET
        do_PATCH = do_GET
        do_DELETE = do_GET
        do_OPTIONS = do_GET

    return ThreadingHTTPServer(("127.0.0.1", port), Handler)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("port", nargs="?", type=int, default=8000)
    parser.add_argument("--root", type=Path, default=DOCS_ROOT)
    args = parser.parse_args()
    if not 0 <= args.port <= 65535:
        parser.error("port must be between 0 and 65535")
    try:
        with create_server(args.port, args.root) as server:
            host, port = server.server_address
            print(f"Serving http://{host}:{port}/", flush=True)
            server.serve_forever()
    except OSError as error:
        print(f"[server] Failed: {error}", file=sys.stderr)
        return 1
    except KeyboardInterrupt:
        pass
    return 0


if __name__ == "__main__":
    sys.exit(main())
