#!/usr/bin/env python3
"""Tests for tools/serve.py using temporary synthetic fixtures only."""
import contextlib
import errno
import http.client
import io
import socket
import sys
import tempfile
import threading
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))
import serve


def write_file(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    if isinstance(data, str):
        data = data.encode("utf-8")
    path.write_bytes(data)


@contextlib.contextmanager
def running_server(root, assets, port=0):
    server = serve.create_server(root, assets, port)
    thread = threading.Thread(
        target=server.serve_forever,
        kwargs={"poll_interval": 0.01},
        daemon=True,
    )
    thread.start()
    try:
        yield server
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=5)


def http_request(server, method, path):
    host, port = server.server_address[:2]
    connection = http.client.HTTPConnection(host, port, timeout=5)
    try:
        connection.request(method, path)
        response = connection.getresponse()
        body = response.read()
        headers = {name.lower(): value for name, value in response.getheaders()}
        return response.status, headers, body
    finally:
        connection.close()


class ViewerServerTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.base = Path(self.temp.name)
        self.root = self.base / "repo"
        self.files = {
            "web/index.html": b"<!doctype html><title>Viewer</title>",
            "web/app.js": b"console.log('ok');",
            "web/module.mjs": b"export default 1;",
            "web/style.css": b"body { margin: 0; }",
            "web/data.json": b'{"ok": true}',
            "web/pixel.png": b"\x89PNG\r\n\x1a\n",
            "web/vector.svg": b"<svg xmlns='http://www.w3.org/2000/svg'/>",
            "web/module.wasm": b"\x00asm\x01\x00\x00\x00",
            "web/download.bin": b"\x00\x01\xffbinary",
            "web/unknown.viewerbin": b"\x02\x03\x04",
            "export/replay/0000.jpg": b"\xff\xd8\xff\xe0JPEG",
            "secret.txt": b"top secret",
        }
        for relative, data in self.files.items():
            write_file(self.root / relative, data)
        self.outside_file = self.base / "outside.txt"
        write_file(self.outside_file, b"outside secret")
        self.assets = {
            "index.html": "web/index.html",
            "app.js": "web/app.js",
            "module.mjs": "web/module.mjs",
            "style.css": "web/style.css",
            "data.json": "web/data.json",
            "pixel.png": "web/pixel.png",
            "vector.svg": "web/vector.svg",
            "module.wasm": "web/module.wasm",
            "download.bin": "web/download.bin",
            "unknown.viewerbin": "web/unknown.viewerbin",
            "room/0000.jpg": "export/replay/0000.jpg",
            "missing-file.png": "web/does-not-exist.png",
        }

    def test_root_maps_to_index_and_nested_paths_work(self):
        with running_server(self.root, self.assets) as server:
            status, headers, body = http_request(server, "GET", "/")
            self.assertEqual(status, 200)
            self.assertEqual(body, self.files["web/index.html"])
            self.assertEqual(headers["content-type"], "text/html")
            status, _, body = http_request(server, "GET", "/index.html")
            self.assertEqual((status, body), (200, self.files["web/index.html"]))
            status, headers, body = http_request(server, "GET", "/room/0000.jpg")
            self.assertEqual((status, body), (200, self.files["export/replay/0000.jpg"]))
            self.assertEqual(headers["content-type"], "image/jpeg")

    def test_query_string_is_ignored(self):
        with running_server(self.root, self.assets) as server:
            status, _, body = http_request(server, "GET", "/?cache=bust")
            self.assertEqual((status, body), (200, self.files["web/index.html"]))
            status, headers, body = http_request(server, "GET", "/module.mjs?v=2&x=1")
            self.assertEqual((status, body), (200, self.files["web/module.mjs"]))
            self.assertEqual(headers["content-type"], "text/javascript")

    def test_head_has_headers_and_no_body(self):
        with running_server(self.root, self.assets) as server:
            status, headers, body = http_request(server, "HEAD", "/")
            self.assertEqual(status, 200)
            self.assertEqual(body, b"")
            self.assertEqual(headers["content-type"], "text/html")
            self.assertEqual(
                headers["content-length"], str(len(self.files["web/index.html"]))
            )
            status, headers, body = http_request(server, "HEAD", "/room/0000.jpg")
            self.assertEqual(status, 200)
            self.assertEqual(body, b"")
            self.assertEqual(headers["content-type"], "image/jpeg")
            self.assertEqual(
                headers["content-length"],
                str(len(self.files["export/replay/0000.jpg"])),
            )
            status, headers, body = http_request(server, "HEAD", "/missing.jpg")
            self.assertEqual(status, 404)
            self.assertEqual(body, b"")
            self.assertGreater(int(headers["content-length"]), 0)

    def test_content_types(self):
        expected = {
            "/": "text/html",
            "/style.css": "text/css",
            "/app.js": "text/javascript",
            "/module.mjs": "text/javascript",
            "/data.json": "application/json",
            "/pixel.png": "image/png",
            "/room/0000.jpg": "image/jpeg",
            "/vector.svg": "image/svg+xml",
            "/module.wasm": "application/wasm",
            "/download.bin": "application/octet-stream",
            "/unknown.viewerbin": "application/octet-stream",
        }
        with running_server(self.root, self.assets) as server:
            for path, mime in expected.items():
                with self.subTest(path=path):
                    status, headers, _ = http_request(server, "GET", path)
                    self.assertEqual(status, 200)
                    self.assertEqual(headers["content-type"], mime)

    def test_missing_and_unlisted_entries_are_not_served(self):
        with running_server(self.root, self.assets) as server:
            for path in (
                "/does-not-exist.html",
                "/room/",
                "/missing-file.png",
                "/secret.txt",
                "/web/index.html",
                "/export/replay/0000.jpg",
                "/tools/assets.json",
            ):
                with self.subTest(path=path):
                    status, _, body = http_request(server, "GET", path)
                    self.assertEqual(status, 404)
                    self.assertNotIn(b"top secret", body)
                    self.assertNotIn(b"outside secret", body)
                    self.assertNotIn(b"<!doctype html>", body)

    def test_traversal_paths_are_refused(self):
        with running_server(self.root, self.assets) as server:
            for path in (
                "/../secret.txt",
                "/%2e%2e/secret.txt",
                "/%2E%2E%2Fsecret.txt",
                "/room/../secret.txt",
                "/..%5csecret.txt",
            ):
                with self.subTest(path=path):
                    status, _, body = http_request(server, "GET", path)
                    self.assertIn(status, (400, 403, 404))
                    self.assertNotIn(b"top secret", body)

    def test_mapped_path_cannot_escape_repository(self):
        assets = {
            "relative.txt": "../outside.txt",
            "absolute.txt": str(self.outside_file),
        }
        with running_server(self.root, assets) as server:
            for path in ("/relative.txt", "/absolute.txt"):
                with self.subTest(path=path):
                    status, _, body = http_request(server, "GET", path)
                    self.assertIn(status, (403, 404))
                    self.assertNotIn(b"outside secret", body)

    def test_symlink_escape_is_refused_but_internal_symlink_works(self):
        link = self.root / "web" / "escape-link.txt"
        try:
            link.symlink_to(self.outside_file)
            internal = self.root / "web" / "internal-link.html"
            internal.symlink_to("index.html")
        except (OSError, NotImplementedError):
            self.skipTest("symlinks are unavailable")
        assets = {
            "escape.txt": "web/escape-link.txt",
            "internal.html": "web/internal-link.html",
        }
        with running_server(self.root, assets) as server:
            status, _, body = http_request(server, "GET", "/escape.txt")
            self.assertIn(status, (403, 404))
            self.assertNotIn(b"outside secret", body)
            status, _, body = http_request(server, "GET", "/internal.html")
            self.assertEqual((status, body), (200, self.files["web/index.html"]))

    def test_only_get_and_head_are_allowed(self):
        with running_server(self.root, self.assets) as server:
            for method in ("POST", "PUT", "DELETE", "PATCH", "OPTIONS"):
                with self.subTest(method=method):
                    status, headers, _ = http_request(server, method, "/")
                    self.assertEqual(status, 405)
                    self.assertEqual(headers["allow"], "GET, HEAD")

    def test_busy_port_falls_back_to_available_port(self):
        busy = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        self.addCleanup(busy.close)
        busy.bind((serve.HOST, 0))
        busy.listen(1)
        busy_port = busy.getsockname()[1]
        with running_server(self.root, self.assets, port=busy_port) as server:
            self.assertEqual(server.server_address[0], "127.0.0.1")
            self.assertNotEqual(server.server_port, busy_port)
            self.assertGreater(server.server_port, 0)
            status, _, body = http_request(server, "GET", "/")
            self.assertEqual((status, body), (200, self.files["web/index.html"]))

    def test_windows_busy_and_blocked_ports_fall_back_without_reuse(self):
        class WinErrorOSError(OSError):
            winerror = 10013

        errors = (
            OSError(errno.EADDRINUSE, "busy"),
            OSError(10048, "busy"),
            OSError(10013, "blocked"),
            WinErrorOSError(errno.EACCES, "blocked"),
        )
        for error in errors:
            with self.subTest(
                errno=error.errno, winerror=getattr(error, "winerror", None)
            ):
                calls = []
                fallback = mock.Mock(server_port=54321)

                def fake_server(root, assets, port, _error=error):
                    calls.append(port)
                    if port:
                        raise _error
                    return fallback

                with mock.patch.object(
                    serve, "ViewerServer", side_effect=fake_server
                ):
                    server = serve.create_server(self.root, self.assets, 8791)
                self.assertIs(server, fallback)
                self.assertEqual(calls, [8791, 0])

                with mock.patch.object(
                    serve, "ViewerServer", side_effect=error
                ):
                    with self.assertRaises(OSError):
                        serve.create_server(self.root, self.assets, 0)

        unrelated = OSError(errno.EACCES, "permission denied")
        with mock.patch.object(serve, "ViewerServer", side_effect=unrelated):
            with self.assertRaises(OSError) as caught:
                serve.create_server(self.root, self.assets, 8791)
        self.assertIs(caught.exception, unrelated)

        if sys.platform == "win32":
            with running_server(self.root, self.assets) as server:
                self.assertFalse(server.allow_reuse_address)

    def test_host_header_and_private_workspace_files(self):
        with running_server(self.root, self.assets) as server:
            conn = http.client.HTTPConnection(*server.server_address[:2], timeout=5)
            self.addCleanup(conn.close)
            conn.request("GET", "/", headers={"Host": "external.invalid"})
            self.assertEqual(conn.getresponse().status, 403)
            for path in ("/.git/config", "/local/video-current", "/work/private", "/.env"):
                self.assertEqual(http_request(server, "GET", path)[0], 404)

    def test_arguments_and_open_behavior(self):
        self.assertEqual(
            (serve.parse_args([]).port, serve.parse_args([]).open_browser),
            (8791, False),
        )
        args = serve.parse_args(["--port", "9000", "--open"])
        self.assertEqual((args.port, args.open_browser), (9000, True))
        for bad_port in ("-1", "65536", "not-a-port"):
            with self.subTest(port=bad_port):
                with contextlib.redirect_stderr(io.StringIO()):
                    with self.assertRaises(SystemExit):
                        serve.parse_args(["--port", bad_port])

        opened = []

        def fake_serve_forever(_server):
            raise KeyboardInterrupt

        output = io.StringIO()
        with mock.patch.object(serve.webbrowser, "open", side_effect=opened.append), \
                mock.patch.object(serve.ViewerServer, "serve_forever", fake_serve_forever), \
                contextlib.redirect_stdout(output):
            result = serve.run(
                self.root, self.assets, port=0, open_browser=True
            )
        self.assertEqual(result, 0)
        self.assertEqual(len(opened), 1)
        self.assertRegex(opened[0], r"^http://127\.0\.0\.1:\d+/$")
        self.assertIn(opened[0], output.getvalue())


if __name__ == "__main__":
    unittest.main()
