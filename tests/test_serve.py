import http.client
import json
import socket
import sys
import threading
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import serve


def fake_scanner(link, received):
    """Answers like an ELM327, splitting replies into pieces as Bluetooth does."""
    while data := link.recv(1024):
        received.append(data)
        link.sendall(b"41 0C ")
        link.sendall(b"1A F8\r\r>")


class ServerTest(unittest.TestCase):
    def setUp(self):
        self.server = serve.make_server(port=0)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.ours, self.theirs = socket.socketpair()
        self.received = []
        threading.Thread(target=fake_scanner, args=(self.theirs, self.received), daemon=True).start()

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.ours.close()
        self.theirs.close()

    def request(self, path, body=None, headers=None, method="POST"):
        connection = http.client.HTTPConnection("127.0.0.1", self.server.server_port)
        connection.request(method, path, json.dumps(body or {}), {"X-OBD": "1", **(headers or {})})
        response = connection.getresponse()
        data = response.read()
        connection.close()
        return response.status, data

    def open(self):
        with mock.patch.object(serve, "open_bluetooth", return_value=self.ours):
            return self.request("/api/open", {"address": "00:11:22:33:44:55"})[0]

    def test_command_round_trip(self):
        self.assertEqual(self.open(), 200)
        status, data = self.request("/api/command", {"command": "010C", "timeout": 2000})
        self.assertEqual((status, json.loads(data)["reply"]), (200, "41 0C 1A F8\r\r>"))

    def test_write_commands_never_reach_the_car(self):
        self.open()
        for command in ("04", "0800", "03\r04", "ATPP00SV00"):
            self.assertEqual(self.request("/api/command", {"command": command})[0], 502)
        self.assertEqual(self.received, [])

    def test_lost_link_is_reported(self):
        self.open()
        self.theirs.shutdown(socket.SHUT_RDWR)
        self.assertEqual(self.request("/api/command", {"command": "010C"})[0], 502)

    def test_other_sites_are_refused(self):
        self.assertEqual(self.request("/api/devices", headers={"X-OBD": "0"})[0], 403)
        self.assertEqual(self.request("/api/devices", headers={"Host": "evil.example"})[0], 403)

    def test_bad_input(self):
        self.assertEqual(self.request("/api/open", {"address": "nonsense"})[0], 502)
        self.assertEqual(self.request("/api/command", {"command": "010C", "timeout": "x"})[0], 400)

    def test_serves_only_the_app_folder(self):
        status, data = self.request("/", method="GET")
        self.assertEqual(status, 200)
        self.assertIn(b"Car dashboard", data)
        self.assertEqual(self.request("/../serve.py", method="GET")[0], 404)


if __name__ == "__main__":
    unittest.main()
