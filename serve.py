#!/usr/bin/env python3
"""Starts the car dashboard at http://localhost:8327. Needs only Python 3.9+, nothing to install.

On Linux it can also hold the Bluetooth link to the scanner itself, as a backup for when
the browser cannot reach it. Only read commands are passed to the car.
"""
import argparse
import json
import re
import socket
import subprocess
import threading
import time
import webbrowser
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

APP = Path(__file__).resolve().parent / "app"
PORT = 8327
ADDRESS = re.compile(r"(?:[0-9A-F]{2}:){5}[0-9A-F]{2}")
# Same rule as app/js/elm.js: nothing that erases codes or commands parts of the car.
READ_ONLY = re.compile(r"AT(Z|E0|L0|S0|H0|AT1|SP0|DPN|RV|I)|(01|02|09)[0-9A-F]{2,4}|03|07|0A")


class ScannerError(Exception):
    pass


def paired_devices():
    try:
        out = subprocess.run(["bluetoothctl", "devices", "Paired"], capture_output=True, text=True, timeout=5).stdout
    except (OSError, subprocess.TimeoutExpired):
        return []
    found = re.findall(r"^Device ((?:[0-9A-F]{2}:){5}[0-9A-F]{2}) (.*)$", out, re.M)
    return [{"address": address, "name": name} for address, name in found]


def open_bluetooth(address):
    if not hasattr(socket, "AF_BLUETOOTH"):
        raise ScannerError("This Python cannot use Bluetooth. Use the Chrome connection instead.")
    problem = None
    for channel in (1, 2):  # ELM327 scanners nearly always listen on channel 1
        link = socket.socket(socket.AF_BLUETOOTH, socket.SOCK_STREAM, socket.BTPROTO_RFCOMM)
        link.settimeout(12)
        try:
            link.connect((address, channel))
            return link
        except OSError as error:
            link.close()
            problem = error
    raise ScannerError(f"Could not reach the scanner over Bluetooth ({problem}). "
                       "Check that the key is ON, Bluetooth is on, and no phone is connected to the scanner.")


class Scanner:
    def __init__(self):
        self.link = None
        self.lock = threading.Lock()

    def open(self, address):
        if not ADDRESS.fullmatch(address):
            raise ScannerError("That is not a Bluetooth address.")
        with self.lock:
            self._drop()
            self.link = open_bluetooth(address)

    def command(self, text, timeout_ms):
        if not READ_ONLY.fullmatch(text):
            raise ScannerError("Refused: the dashboard only sends read commands.")
        with self.lock:
            if not self.link:
                raise ScannerError("The scanner is not connected.")
            try:
                self._discard_stale()
                self.link.settimeout(5)
                self.link.sendall(text.encode("ascii") + b"\r")
                return self._read_reply(min(max(timeout_ms, 100), 30000) / 1000)
            except OSError as error:
                self._drop()
                raise ScannerError("The scanner stopped answering. Connect again.") from error

    def close(self):
        with self.lock:
            self._drop()

    def _discard_stale(self):
        self.link.setblocking(False)
        try:
            while True:
                if not self.link.recv(1024):
                    raise ConnectionError("link closed")
        except BlockingIOError:
            pass

    def _read_reply(self, seconds):
        deadline = time.monotonic() + seconds
        reply = b""
        while b">" not in reply:
            left = deadline - time.monotonic()
            if left <= 0:
                raise TimeoutError("no reply")
            self.link.settimeout(left)
            chunk = self.link.recv(1024)
            if not chunk:
                raise ConnectionError("link closed")
            reply += chunk
        return reply.decode("latin-1")

    def _drop(self):
        if self.link:
            self.link.close()
            self.link = None


class Handler(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, ".js": "text/javascript"}

    def __init__(self, *args, scanner, **kwargs):
        self.scanner = scanner
        super().__init__(*args, directory=str(APP), **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def log_message(self, *args):
        pass

    def do_POST(self):
        # The Host check and custom header stop other websites from reaching the car through this server.
        host = (self.headers.get("Host") or "").rsplit(":", 1)[0]
        if host not in ("localhost", "127.0.0.1") or self.headers.get("X-OBD") != "1":
            return self._reply(403, {"error": "Not allowed."})
        try:
            size = min(int(self.headers.get("Content-Length") or 0), 4096)
            body = json.loads(self.rfile.read(size) or b"{}")
            self._reply(200, self._act(body))
        except ScannerError as error:
            self._reply(502, {"error": str(error)})
        except (ValueError, TypeError, AttributeError):
            self._reply(400, {"error": "Bad request."})

    def _act(self, body):
        if self.path == "/api/devices":
            return {"devices": paired_devices()}
        if self.path == "/api/open":
            self.scanner.open(str(body.get("address", "")))
            return {}
        if self.path == "/api/command":
            return {"reply": self.scanner.command(str(body.get("command", "")), int(body.get("timeout", 5000)))}
        if self.path == "/api/close":
            self.scanner.close()
            return {}
        raise ScannerError("Unknown request.")

    def _reply(self, status, data):
        payload = json.dumps(data).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)


def make_server(port=PORT, scanner=None):
    return ThreadingHTTPServer(("127.0.0.1", port), partial(Handler, scanner=scanner or Scanner()))


def open_browser(url):
    for name in ("google-chrome", "chromium", "chromium-browser", "microsoft-edge"):
        try:
            return webbrowser.get(name).open(url)
        except webbrowser.Error:
            continue
    return webbrowser.open(url)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=PORT)
    parser.add_argument("--no-browser", action="store_true", help="do not open the browser")
    options = parser.parse_args()
    server = make_server(options.port)
    url = f"http://localhost:{options.port}"
    print(f"Car dashboard running at {url}\nKeep this window open. Press Ctrl+C to stop.")
    if not options.no_browser:
        open_browser(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")


if __name__ == "__main__":
    main()
