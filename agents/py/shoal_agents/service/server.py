"""serve: a thin HTTP wrapper over intake, on the loopback address only."""

from __future__ import annotations

import json
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, HTTPServer

from . import store
from .config import MAX_BODY, format_time
from .verify import intake

STATUS = {"queued": 202, "duplicate": 200, "ignored": 200}


def serve(state, cfg, secret, host, port) -> int:
    class Handler(BaseHTTPRequestHandler):
        def _send(self, code, obj):
            data = json.dumps(obj).encode()
            self.send_response(code)
            self.send_header("content-type", "application/json")
            self.send_header("content-length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def do_GET(self):
            if self.path == "/health":
                self._send(200, {"ok": True})
            else:
                self._send(404, {"error": "not found"})

        def do_POST(self):
            if self.path != "/webhook":
                return self._send(404, {"error": "not found"})
            size = int(self.headers.get("content-length") or 0)
            if size > MAX_BODY:
                return self._send(413, {"error": "body too large"})
            body = self.rfile.read(size)
            db = store.open_store(state)
            try:
                now = format_time(datetime.now(timezone.utc))
                reply = intake(
                    db, state, cfg, secret, body,
                    self.headers.get("x-shoal-signature", ""),
                    self.headers.get("x-shoal-delivery", ""), now,
                )  # fmt: skip
            finally:
                db.close()
            code = STATUS.get(reply["result"])
            if code is None:
                code = 401 if reply["reason"] in ("bad-signature", "stale") else 400
            self._send(code, reply)

        def log_message(self, *args):
            pass

    httpd = HTTPServer((host, port), Handler)
    print(
        json.dumps({"listening": f"{host}:{httpd.server_address[1]}"}), flush=True
    )
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        httpd.server_close()
    return 0
