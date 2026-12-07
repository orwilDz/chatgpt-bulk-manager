#!/usr/bin/env python3
"""
Local HTTPS fake of the ChatGPT backend, for the integration test.

  python3 test/server.py [port]

Serves the project over HTTPS so the extension can be loaded by Chrome with
--host-resolver-rules="MAP chatgpt.com:443 127.0.0.1:8443". Logs every PATCH /
DELETE so the test can assert what really happened server-side.

Generate the certificate first:

  openssl req -x509 -newkey rsa:2048 -nodes -days 2 \
    -keyout test/keys/key.pem -out test/keys/cert.pem -subj "/CN=chatgpt.com"
"""
import json
import os
import ssl
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse, parse_qs

ROOT = Path(__file__).resolve().parent.parent
KEYS = Path(__file__).resolve().parent / "keys"

# CGBM_DELETE=missing makes DELETE answer 405, so the PATCH {is_visible:false}
# fallback path of page-bridge.js can be exercised.
DELETE_DISABLED = os.environ.get("CGBM_DELETE") == "missing"

LOG = []
CONVERSATIONS = [
    {
        "id": f"conv-{i:04d}",
        "title": f"Conversation {i} — un titre assez long pour tester la troncature",
        "create_time": 1765000000 - i * 3600,
        "update_time": 1765000000 - i * 60,
        "is_archived": False,
    }
    for i in range(1, 21)
]


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def log_message(self, fmt, *args):  # keep the console readable
        pass

    def _json(self, payload, status=200):
        body = json.dumps(payload).encode()
        self.send_response(status)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(body)))
        self.send_header("cache-control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        path = urlparse(self.path).path
        if path.startswith("/c/"):
            # Serve the fake ChatGPT page at a conversation URL, so the
            # "delete the conversation you are viewing" case can be tested.
            self.path = "/test/e2e.html"
            return super().do_GET()
        if path == "/api/auth/session":
            return self._json({"accessToken": "test-token", "user": {"email": "test@example.com"}})
        if path == "/backend-api/conversations":
            qs = parse_qs(urlparse(self.path).query)
            offset = int(qs.get("offset", ["0"])[0])
            limit = int(qs.get("limit", ["100"])[0])
            items = CONVERSATIONS[offset : offset + limit]
            return self._json({"items": items, "total": len(CONVERSATIONS), "limit": limit, "offset": offset})
        if path == "/__log":
            return self._json(LOG)
        if path == "/__reset":
            LOG.clear()
            return self._json({"ok": True})
        return super().do_GET()

    def _body(self):
        length = int(self.headers.get("content-length") or 0)
        raw = self.rfile.read(length) if length else b""
        try:
            return json.loads(raw or b"{}")
        except Exception:
            return {"raw": raw.decode(errors="replace")}

    def do_PATCH(self):
        path = urlparse(self.path).path
        if path.startswith("/backend-api/conversation/"):
            cid = path.rsplit("/", 1)[-1]
            body = self._body()
            LOG.append({"method": "PATCH", "id": cid, "body": body})
            return self._json({"success": True})
        return self._json({"detail": "not found"}, 404)

    def do_DELETE(self):
        path = urlparse(self.path).path
        if path.startswith("/backend-api/conversation/"):
            if DELETE_DISABLED:
                return self._json({"detail": "method not allowed"}, 405)
            cid = path.rsplit("/", 1)[-1]
            LOG.append({"method": "DELETE", "id": cid})
            return self._json({"success": True})
        return self._json({"detail": "not found"}, 404)

    def end_headers(self):
        # The test page is loaded over https://chatgpt.com; nothing else.
        super().end_headers()


def main():
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8443
    httpd = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    ctx.load_cert_chain(KEYS / "cert.pem", KEYS / "key.pem")
    httpd.socket = ctx.wrap_socket(httpd.socket, server_side=True)
    print(f"https://chatgpt.com:{port}/test/e2e.html")
    httpd.serve_forever()


if __name__ == "__main__":
    main()
