#!/usr/bin/env python3
"""Local, standard-library-only replay server (Python 3.9+)."""
from __future__ import annotations

import argparse
import errno
import os
import shutil
import socket
import sys
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit

from replay_assets import ROOT, replay_assets

HOST = "127.0.0.1"
DEFAULT_PORT = 8791
CHUNK_SIZE = 64 * 1024

MIME_TYPES = {
    ".html": "text/html",
    ".css": "text/css",
    ".js": "text/javascript",
    ".mjs": "text/javascript",
    ".json": "application/json",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".wasm": "application/wasm",
    ".bin": "application/octet-stream",
}

# Windows reports blocked/busy ports as WSAEACCES (10013) or WSAEADDRINUSE (10048).
BUSY_ERRNOS = {errno.EADDRINUSE, 10013, 10048}


def content_type(path):
    """Return a deterministic MIME type for a file path."""
    return MIME_TYPES.get(path.suffix.lower(), "application/octet-stream")


def url_key(request_path):
    """Translate a request target to an assets key, or None if it is unsafe."""
    try:
        path = unquote(urlsplit(request_path).path)
    except ValueError:
        return None
    if not path.startswith("/") or "\x00" in path or "\\" in path:
        return None
    if path == "/":
        return "index.html"
    key = path[1:]
    if not key or any(part in (".", "..") for part in key.split("/")):
        return None
    return key


def port_number(value):
    try:
        port = int(value)
    except ValueError:
        raise argparse.ArgumentTypeError("port must be an integer") from None
    if not 0 <= port <= 65535:
        raise argparse.ArgumentTypeError("port must be between 0 and 65535")
    return port


def parse_args(argv=None):
    parser = argparse.ArgumentParser(
        description="Run the three SplatLab scenes on this computer only."
    )
    parser.add_argument(
        "--port",
        type=port_number,
        default=DEFAULT_PORT,
        metavar="PORT",
        help=f"TCP port (default: {DEFAULT_PORT}); picks a free port if busy",
    )
    parser.add_argument(
        "--open",
        action="store_true",
        dest="open_browser",
        help="open the viewer in the default browser",
    )
    parser.add_argument("--check", action="store_true", help="check the replay data without starting a server")
    return parser.parse_args(argv)


class ViewerServer(ThreadingHTTPServer):
    address_family = socket.AF_INET
    daemon_threads = True

    def __init__(self, root, assets, port=0):
        self.root = Path(root).resolve()
        self.assets = dict(assets)
        self.allow_reuse_address = os.name != "nt"
        super().__init__((HOST, port), ViewerHandler)

    def server_bind(self):
        exclusive = getattr(socket, "SO_EXCLUSIVEADDRUSE", None)
        if os.name == "nt" and exclusive is not None:
            self.socket.setsockopt(socket.SOL_SOCKET, exclusive, 1)
        super().server_bind()


def _port_busy(exc):
    codes = {exc.errno, getattr(exc, "winerror", None)}
    return any(code in BUSY_ERRNOS for code in codes)


def create_server(root, assets, port=DEFAULT_PORT):
    """Bind the requested port, falling back to an OS-assigned free port."""
    try:
        return ViewerServer(root, assets, port)
    except OSError as exc:
        if port == 0 or not _port_busy(exc):
            raise
        return ViewerServer(root, assets, 0)


class ViewerHandler(BaseHTTPRequestHandler):
    server_version = "ViewerServer/1.0"

    def do_GET(self):
        self._serve(send_body=True)

    def do_HEAD(self):
        self._serve(send_body=False)

    def _method_not_allowed(self):
        self._error(405, "Method Not Allowed", True, {"Allow": "GET, HEAD"})

    do_POST = do_PUT = do_DELETE = do_PATCH = do_OPTIONS = _method_not_allowed

    def log_message(self, format, *args):
        pass

    def _send(self, status, body=b"", message_type="text/plain; charset=utf-8",
              send_body=True, extra_headers=None):
        self.send_response(status)
        self.send_header("Content-Type", message_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("X-Content-Type-Options", "nosniff")
        for name, value in (extra_headers or {}).items():
            self.send_header(name, value)
        self.end_headers()
        if send_body and body:
            try:
                self.wfile.write(body)
            except (BrokenPipeError, ConnectionResetError):
                pass

    def _error(self, status, reason, send_body, extra_headers=None):
        self._send(
            status,
            (reason + "\n").encode("utf-8"),
            send_body=send_body,
            extra_headers=extra_headers,
        )

    def _serve(self, send_body):
        if self.headers.get("Host", "").split(":")[0].lower() not in (HOST, "localhost"):
            return self._error(403, "Forbidden", send_body)
        key = url_key(self.path)
        if key is None:
            self._error(400, "Bad Request", send_body)
            return

        cached = self.server.assets.get(key)
        if cached is None:
            self._error(404, "Not Found", send_body)
            return

        try:
            relative = Path(cached)
            if relative.is_absolute():
                raise ValueError("absolute asset path")
            target = (self.server.root / relative).resolve(strict=True)
        except (OSError, RuntimeError, ValueError):
            self._error(404, "Not Found", send_body)
            return

        if not target.is_relative_to(self.server.root):
            self._error(403, "Forbidden", send_body)
            return
        if not target.is_file():
            self._error(404, "Not Found", send_body)
            return

        try:
            handle = target.open("rb")
        except OSError:
            self._error(404, "Not Found", send_body)
            return

        with handle:
            size = os.fstat(handle.fileno()).st_size
            self.send_response(200)
            self.send_header("Content-Type", content_type(target))
            self.send_header("Content-Length", str(size))
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Cross-Origin-Resource-Policy", "same-origin")
            self.send_header("Cache-Control", "no-cache")
            self.end_headers()
            if send_body:
                try:
                    shutil.copyfileobj(handle, self.wfile, CHUNK_SIZE)
                except (BrokenPipeError, ConnectionResetError):
                    pass


def run(root, assets, port=DEFAULT_PORT, open_browser=False):
    server = create_server(root, assets, port)
    url = f"http://{HOST}:{server.server_port}/"
    try:
        print(url, flush=True)
        print("SplatLab | Press Ctrl+C to stop.", flush=True)
        if open_browser:
            webbrowser.open(url)
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
    return 0


def main(argv=None):
    args = parse_args(argv)
    try:
        assets = replay_assets()
        if args.check:
            print(f"Checked {len(assets)} replay files.")
            return 0
        return run(ROOT, assets, port=args.port, open_browser=args.open_browser)
    except (OSError, ValueError) as exc:
        print(f"serve.py: error: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
