"""Serve only the app's static assets on the local loopback interface."""

import argparse
import re
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parent
ASSETS = {
    "/": ("web/studio.html", "text/html"),
    "/legacy": ("index.html", "text/html"),
    "/style.css": ("style.css", "text/css"),
    "/app.js": ("app.js", "text/javascript"),
    "/core.js": ("core.js", "text/javascript"),
}
for name in ["studio.js", "dsp.js", "analysis.js", "worker.js"]:
    ASSETS["/web/" + name] = ("web/" + name, "text/javascript")
ASSETS["/web/studio.css"] = ("web/studio.css", "text/css")
ASSETS["/web/dsp.wasm"] = ("web/dsp.wasm", "application/wasm")
ASSETS["/web/icon.svg"] = ("web/icon.svg", "image/svg+xml")
for name in ["Shrikhand.woff2", "Outfit.woff2"]:
    ASSETS["/web/fonts/" + name] = ("tapes/page/" + name, "font/woff2")
ASSETS["/tapes/"] = ("tapes/index.html", "text/html")
SAME_ORIGIN = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; worker-src 'self'; connect-src "
# The tape rescue is one closed file: its own script, fonts and sounds, and no way to talk to anything.
ONE_FILE = "default-src 'none'; script-src 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'unsafe-inline'; font-src data:; base-uri 'none'; frame-ancestors 'none'"
for name in ["build.json", "independent-reconciliation.json"]:
    ASSETS["/evidence/" + name] = ("evidence/" + name, "application/json")
ASSETS["/media/provenance.json"] = ("media/provenance.json", "application/json")
for name in [
    "5694-64038-0002",
    "3000-15664-0002",
    "7850-286674-0000",
    "84-121550-0000",
]:
    ASSETS["/media/" + name + ".wav"] = ("media/" + name + ".wav", "audio/wav")


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        hosts = self.headers.get_all("Host", [])
        match = (
            re.fullmatch(
                r"(?:localhost|127\.0\.0\.1)(?::([0-9]{1,5}))?", hosts[0], re.I
            )
            if len(hosts) == 1
            else None
        )
        valid = match is not None and (
            match.group(1) is None or 1 <= int(match.group(1)) <= 65535
        )
        asset = ASSETS.get(urlsplit(self.path).path) if valid else None
        status = 200 if asset else 404 if valid else 400
        body = (
            (ROOT / asset[0]).read_bytes()
            if asset
            else b"Not found" if valid else b"Use a loopback Host header"
        )
        self.send_response(status)
        mime = asset[1] if asset else "text/plain"
        self.send_header(
            "Content-Type",
            mime
            + (
                "; charset=utf-8"
                if mime.startswith("text/") or mime == "application/json"
                else ""
            ),
        )
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        legacy = urlsplit(self.path).path in [
            "/legacy",
            "/app.js",
            "/core.js",
            "/style.css",
        ]
        self.send_header(
            "Content-Security-Policy",
            ONE_FILE
            if urlsplit(self.path).path == "/tapes/"
            else SAME_ORIGIN + ("'none'" if legacy else "'self'"),
        )
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    do_HEAD = do_GET


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8000)
    args = parser.parse_args()
    server = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    print(f"Signal Study: http://127.0.0.1:{server.server_port}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
