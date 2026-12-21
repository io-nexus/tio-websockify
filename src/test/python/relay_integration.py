"""Run after build; uses only the Python standard library and an isolated Java process."""
import base64
from concurrent.futures import ThreadPoolExecutor
import contextlib
import json
import os
from pathlib import Path
import re
import socket
import struct
import subprocess
import time
import urllib.request

ROOT = Path(__file__).resolve().parents[3]


def receive(sock, size):
    data = bytearray()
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
    if size < 126:
        header = bytes([128 | opcode, 128 | size])
    elif size <= 65535:
        header = bytes([128 | opcode, 254]) + struct.pack("!H", size)
    else:
        header = bytes([128 | opcode, 255]) + struct.pack("!Q", size)
    key = (mask * ((size + 3) // 4))[:size]
    masked = int.from_bytes(payload, 'big') ^ int.from_bytes(key, 'big')
    sock.sendall(header + mask + masked.to_bytes(size, 'big'))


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


def slow_readers(port, backend):
    # Saturate both directions independently; TCP segmentation and WebSocket
    # frame boundaries need not match. An unrelated session must still work.
    with ThreadPoolExecutor(max_workers=2) as pool, websocket(port) as ws, backend.accept()[0] as tcp:
        for sock in (tcp, ws):
            sock.settimeout(15)
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_SNDBUF, 65536)
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_RCVBUF, 65536)
        data = os.urandom(8 * 1024 * 1024 + 123)
        outbound = os.urandom(len(data))
        block = 256 * 1024

        def upload():
            for offset in range(0, len(outbound), block):
                send(ws, outbound[offset:offset + block])

        download = pool.submit(tcp.sendall, data)
        uploading = pool.submit(upload)
        time.sleep(0.3)
        with websocket(port) as other, backend.accept()[0] as peer:
            peer.settimeout(5)
            send(other, b"input")
            assert receive(peer, 5) == b"input"
            peer.sendall(b"screen")
            assert frame(other) == (2, b"screen")
        assert not download.done() and not uploading.done(), "expected backpressure on both senders"
        offset = 0
        while offset < len(data):
            opcode, chunk = frame(ws)
            assert opcode == 2 and chunk and chunk == data[offset:offset + len(chunk)]
            offset += len(chunk)
        download.result()
        assert receive(tcp, len(outbound)) == outbound
        uploading.result()
        # Disconnect the slow consumer while its peer has a read suspended.
        blocked = pool.submit(tcp.sendall, data)
        time.sleep(0.2)
        assert not blocked.done()
        ws.close()
        try:
            blocked.result(timeout=5)
        except (ConnectionResetError, BrokenPipeError):
            pass
        closed(tcp)
    print("PASS slow full-duplex readers, large frames, concurrent session and close under pressure")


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
            pages = ROOT / 'src/main/resources/pages'
            def get(path):
                with opener.open(f"http://127.0.0.1:{port}/{path}") as response:
                    assert response.status == 200, path
                    return response.read()

            main_page = get('vnc.html')
            base = re.search(rb'<base href="\./(novnc-\d{17})/">', main_page)
            assert base, 'missing build-specific noVNC asset directory'
            version = base.group(1)
            for path, html in [('vnc.html', main_page), ('vnc_lite.html', get('vnc_lite.html'))]:
                assert html == (pages / path).read_bytes().replace(b'@novnc.assets@', version), path
            assert get('vnc_auto.html') == (pages / 'vnc_auto.html').read_bytes()
            for path in ('package.json', 'defaults.json', 'mandatory.json', 'app/styles/base.css',
                         'core/rfb.js', 'core/websock.js', 'app/ui.js', 'app/error-handler.js',
                         'extensions/session.js', 'extensions/session.css', 'extensions/network.js',
                         'extensions/performance.js', 'extensions/clipboard.js'):
                assert get(version.decode() + '/' + path) == get(path) == (pages / path).read_bytes(), path
            with opener.open(f"http://127.0.0.1:{port}/websocketify/index") as response:
                assert isinstance(json.load(response), dict)
            print("PASS static noVNC and JSON status endpoint")
            slow_readers(port, backend)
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

