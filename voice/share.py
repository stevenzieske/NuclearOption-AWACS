"""The scope on a phone or tablet in the home network: the built page, and the mod's stream passed on. View only.

uv run python share.py       from the voice folder, after `pnpm build`; prints the address to open
python3 share.py --check     needs nothing: tries the server against a stand-in for the mod

The mod is not touched: it stays on 127.0.0.1, and this is one of its readers. PLAN.md, "Phone and tablet".
"""
import hmac, ipaddress, queue, secrets, socket, sys, tempfile, threading, time, urllib.error, urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from serve import TOKEN_FILE

PORT = 42682
MOD_PORT = 42680
PAGE = Path(__file__).parent.parent / "dist/index.html"
VIEWERS = 4
CONNECTIONS = 16


class Relay:
    """Reads the mod's stream and hands every frame to the viewers; a late one first gets the last of each kind."""

    def __init__(self, token, port=MOD_PORT):
        self.token, self.port = token, port
        self.lock = threading.Lock()
        self.kept, self.viewers, self.up = {}, set(), False

    def run(self):
        while True:
            try:
                self.read()
            except OSError:
                pass
            with self.lock:
                self.up, self.kept, self.viewers = False, {}, set()
            time.sleep(1)

    def read(self):
        with socket.create_connection(("127.0.0.1", self.port), timeout=5) as mod:
            mod.sendall(f"GET /{self.token} HTTP/1.1\r\nHost: 127.0.0.1:{self.port}\r\nOrigin: null\r\n\r\n".encode())
            stream = mod.makefile("rb")
            if b" 200 " not in stream.readline():
                return
            while stream.readline() not in (b"\r\n", b""):
                pass
            mod.settimeout(None)  # nothing is sent in the game's menu
            with self.lock:
                self.up = True
            frame = b""
            while line := stream.readline():
                frame += line
                if line == b"\n":
                    self.publish(frame)
                    frame = b""

    def publish(self, frame):
        name = frame.split(b"\n", 1)[0] if frame.startswith(b"event: ") else b""
        with self.lock:
            self.kept[name] = frame
            for viewer in list(self.viewers):
                try:
                    viewer.put_nowait(frame)
                except queue.Full:  # too slow to keep up: dropped, its page connects again
                    self.viewers.discard(viewer)

    def join(self):
        with self.lock:
            if not self.up or len(self.viewers) >= VIEWERS:
                return None
            viewer = queue.Queue(50)
            for frame in self.kept.values():
                viewer.put(frame)
            self.viewers.add(viewer)
            return viewer


def near(address):
    """Only this computer and private networks: nothing from the internet, should the port be forwarded."""
    return ipaddress.ip_address(address).is_private


def handler(pair, relay, page):
    class Handler(BaseHTTPRequestHandler):
        timeout = 10

        def head(self, status, kind="text/plain", length=None):
            self.send_response(status)
            self.send_header("Content-Type", kind)
            if length is not None:
                self.send_header("Content-Length", str(length))
            for name, value in (("Cache-Control", "no-store"), ("Referrer-Policy", "no-referrer"), ("X-Content-Type-Options", "nosniff"), ("X-Frame-Options", "DENY")):
                self.send_header(name, value)
            self.end_headers()

        def do_GET(self):
            # The Host must be the address that was reached: a web page using a name of its own (DNS rebinding) fails.
            here = "%s:%d" % self.connection.getsockname()[:2]
            if not near(self.client_address[0]) or self.headers.get("Host") != here:
                return self.head(403, length=0)
            # Two things and no more: nothing else in dist, token.js above all, can be asked for.
            if self.path == "/":
                # The mark tells the page it is a viewer: no token field, no controller.
                body = page.read_bytes().replace(b"<head>", b'<head><meta name="awacs-share">', 1)
                self.head(200, "text/html; charset=utf-8", len(body))
                return self.wfile.write(body)
            if not self.path.startswith("/events/"):
                return self.head(404, length=0)
            if not hmac.compare_digest(self.path.encode(), b"/events/" + pair.encode()):
                return self.head(403, length=0)
            viewer = relay.join()
            if viewer is None:
                return self.head(503, length=0)
            self.head(200, "text/event-stream")
            quiet = 0
            try:
                while viewer in relay.viewers or not viewer.empty():
                    try:
                        frame, quiet = viewer.get(timeout=1), 0
                    except queue.Empty:
                        quiet += 1
                        if quiet < 5:
                            continue
                        frame, quiet = b": still here\n\n", 0  # finds a page that left
                    self.wfile.write(frame)
            except OSError:
                pass
            finally:
                with relay.lock:
                    relay.viewers.discard(viewer)

        def log_message(self, *args):  # the path holds the pairing token
            pass

    return Handler


class Server(ThreadingHTTPServer):
    """As ThreadingHTTPServer, with a limit on how many are talked to at once."""

    daemon_threads = True

    def __init__(self, address, handler):
        self.free = threading.BoundedSemaphore(CONNECTIONS)
        super().__init__(address, handler)

    def process_request(self, request, client):
        if not self.free.acquire(blocking=False):
            return self.shutdown_request(request)
        super().process_request(request, client)

    def process_request_thread(self, request, client):
        try:
            super().process_request_thread(request, client)
        finally:
            self.free.release()


def address():
    """The address of this computer in the home network; nothing is sent to find it."""
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as line:
        try:
            line.connect(("10.255.255.255", 1))
            return line.getsockname()[0]
        except OSError:
            return "127.0.0.1"


def check():
    frames = b'event: map\ndata: "m"\n\nevent: state\ndata: 1\n\n'
    send = queue.Queue()

    # The mod's side of it, as Server.cs answers.
    mod = socket.create_server(("127.0.0.1", 0))

    def play():
        line, _ = mod.accept()
        request = line.recv(1000)
        assert request.startswith(b"GET /modtoken ") and b"Origin: null" in request
        line.sendall(b"HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\n\r\n" + frames)
        while frame := send.get():
            line.sendall(frame)
        line.close()
        mod.close()

    threading.Thread(target=play, daemon=True).start()
    with tempfile.TemporaryDirectory() as folder:
        page = Path(folder) / "index.html"
        page.write_text("<html><head></head></html>")
        (Path(folder) / "token.js").write_text("secret")
        relay = Relay("modtoken", mod.getsockname()[1])
        server = Server(("127.0.0.1", 0), handler("pair", relay, page))
        threading.Thread(target=server.serve_forever, daemon=True).start()
        base = f"http://127.0.0.1:{server.server_port}"

        def get(path, host=None):
            try:
                return urllib.request.urlopen(urllib.request.Request(base + path, headers={"Host": host} if host else {}), timeout=5)
            except urllib.error.HTTPError as error:
                return error

        assert get("/events/pair").status == 503  # no game yet
        threading.Thread(target=relay.run, daemon=True).start()
        for _ in range(100):
            if len(relay.kept) == 2:
                break
            time.sleep(0.02)
        assert get("/").read() == b'<html><head><meta name="awacs-share"></head></html>'
        assert [get(path).status for path in ("/token.js", "/../token.js", "/index.html", "/events/wrong", "/events/")] == [404, 404, 404, 403, 403]
        assert get("/", host="evil.example:80").status == 403
        assert near("192.168.1.20") and near("127.0.0.1") and not near("8.8.8.8")
        viewers = [get("/events/pair") for _ in range(VIEWERS)]
        assert viewers[0].read(len(frames)) == frames  # a late viewer gets the map and the last state
        assert get("/events/pair").status == 503  # full
        send.put(b"event: state\ndata: 2\n\n")
        assert viewers[1].read(len(frames) + 22) == frames + b"event: state\ndata: 2\n\n"
        send.put(None)  # the game ends: the viewers are let go, and told there is no game
        assert viewers[2].read().endswith(b"data: 2\n\n")
        assert get("/events/pair").status == 503
        server.shutdown()
    print("ok: the share server shows the page and the stream, and nothing else")


if __name__ == "__main__":
    if "--check" in sys.argv:
        check()
    else:
        if not TOKEN_FILE.is_file():
            sys.exit(f"no token at {TOKEN_FILE}: start the game with the mod once, or set AWACS_TOKEN_FILE")
        if not PAGE.is_file():
            sys.exit("no dist/index.html: run pnpm build")
        relay = Relay(TOKEN_FILE.read_text().strip())
        threading.Thread(target=relay.run, daemon=True).start()
        pair = secrets.token_hex(24)
        server = Server(("0.0.0.0", PORT), handler(pair, relay, PAGE))
        print(f"open on your phone or tablet:  http://{address()}:{PORT}/#{pair}\nCtrl+C stops sharing", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
