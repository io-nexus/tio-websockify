"""Run after build; uses only the Python standard library and an isolated Java process."""
import base64
import contextlib
import json
import os
from pathlib import Path
import socket
import struct
import subprocess
import time
import urllib.request

ROOT = Path(__file__).resolve().parents[3]


def receive(sock, size):
    data = b""
    while len(data) < size:
        chunk = sock.recv(size - len(data))
        if not chunk:
            raise EOFError("Peer disconnected")
        data += chunk
    return data


def frame(sock):
    header = receive(sock, 2)
    size = header[1] & 127
    if size == 126:
        size = struct.unpack("!H", receive(sock, 2))[0]
    elif size == 127:
        size = struct.unpack("!Q", receive(sock, 8))[0]
    return header[0] & 15, receive(sock, size)


def send(sock, payload, opcode=2):
    mask = os.urandom(4)
    size = len(payload)
    header = bytes([128 | opcode, 128 | size]) if size < 126 else bytes([128 | opcode, 254]) + struct.pack("!H", size)
    sock.sendall(header + mask + bytes(value ^ mask[i % 4] for i, value in enumerate(payload)))


def websocket(port):
    sock = socket.create_connection(("127.0.0.1", port), timeout=5)
    key = base64.b64encode(os.urandom(16)).decode()
    sock.sendall((f"GET /websockify HTTP/1.1\r\nHost: localhost:{port}\r\nUpgrade: websocket\r\n"
                  f"Connection: Upgrade\r\nSec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\n\r\n").encode())
    response = b""
    while not response.endswith(b"\r\n\r\n"):
        response += receive(sock, 1)
    assert b" 101 " in response, response
    return sock


def closed(sock):
    try:
        assert sock.recv(1) == b"", "Expected disconnected socket"
    except ConnectionResetError:
        pass


@contextlib.contextmanager
def app(target):
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]
    with open(ROOT / "target" / "relay-integration.log", "a", encoding="utf-8") as log:
        process = subprocess.Popen([os.environ.get("RELAY_JAVA", "java"), "-XX:ActiveProcessorCount=2", "-jar",
            str(ROOT / "target" / "tio-websockify-1.0.0.jar"), f"--server.port={port}",
            f"--vnc-server={target}"], cwd=ROOT, stdout=log, stderr=log)
        try:
            for attempt in range(100):
                if process.poll() is not None:
                    raise RuntimeError("Java exited; inspect target/relay-integration.log")
                try:
                    with socket.create_connection(("127.0.0.1", port), timeout=0.2):
                        break
                except OSError:
                    time.sleep(0.1)
            else:
                raise TimeoutError("Server did not start")
            yield port
        finally:
            process.terminate()
            try:
                process.wait(timeout=10)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait()


def main():
    with socket.socket() as backend:
        backend.bind(("127.0.0.1", 0))
        backend.listen()
        backend.settimeout(5)
        target = f"127.0.0.1:{backend.getsockname()[1]}"
        with app(target) as port:
            opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
            with opener.open(f"http://127.0.0.1:{port}/vnc.html") as response:
                assert response.status == 200
            with opener.open(f"http://127.0.0.1:{port}/websocketify/index") as response:
                assert isinstance(json.load(response), dict)
            print("PASS static noVNC and JSON status endpoint")
            for attempt in range(20):
                with websocket(port) as ws:
                    tcp, _ = backend.accept()
                    with tcp:
                        tcp.settimeout(5)
                        tcp.sendall(b"RFB 003.008\n")
                        assert frame(ws) == (2, b"RFB 003.008\n")
                        payload = bytes(range(256)) * 16
                        send(ws, payload)
                        assert receive(tcp, len(payload)) == payload
                        tcp.sendall(payload)
                        data = b""
                        while len(data) < len(payload):
                            opcode, chunk = frame(ws)
                            assert opcode == 2
                            data += chunk
                        assert data == payload
                        if attempt % 4 == 0:
                            ws.close()
                            closed(tcp)
                        elif attempt % 4 == 1:
                            tcp.close()
                            closed(ws)
                        elif attempt % 4 == 2:
                            send(ws, b"unsupported", 1)
                            closed(ws)
                            closed(tcp)
                        else:
                            send(ws, struct.pack("!H", 1000), 8)
                            closed(tcp)
            print("PASS 20 relay sessions: binary data, abrupt client disconnect, backend EOF, text rejection, close frames")
    with app(target) as port:
        with websocket(port) as ws:
            closed(ws)
    print("PASS refused backend connection")
    with app("invalid-target") as port:
        with websocket(port) as ws:
            closed(ws)
    print("PASS invalid backend configuration")


if __name__ == "__main__":
    main()

