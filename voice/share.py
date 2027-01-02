"""The scope on a phone or tablet in the home network: the built page, and the mod's stream passed on. View only.

The switch "Share with phones" on the scope starts it, inside the voice service (serve.py).
uv run python share.py       by hand instead, from the voice folder; prints the address to open
python3 share.py --check     needs nothing: tries the server against a stand-in for the mod

The mod is not touched: it stays on 127.0.0.1, and this is one of its readers. PLAN.md, "Phone and tablet".
"""
import collections, hmac, ipaddress, json, queue, secrets, socket, sys, tempfile, threading, time, urllib.error, urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from serve import TOKEN_FILE

PORT = 42682
MOD_PORT = 42680
PAGE = Path(__file__).parent.parent / "dist/index.html"
VIEWERS = 4
CONNECTIONS = 16
PER_ADDRESS = 6  # a page and its stream need two


class Relay:
    """Reads the mod's stream and hands every frame to the viewers; a late one first gets the last of each kind."""

    def __init__(self, token, port=MOD_PORT):
        self.token, self.port = token, port
        self.lock = threading.Lock()
        self.kept, self.viewers, self.up = {}, set(), False
        self.mod, self.stopped = None, threading.Event()
        self.own = b""  # what the scope on the computer says, which the mod does not know: the bullseye

    def stop(self):
        self.stopped.set()
        if self.mod:
            try:
                self.mod.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass

    def run(self):
        while not self.stopped.is_set():
            try:
                self.read()
            except OSError:
                pass
            with self.lock:
                self.up, self.kept, self.viewers = False, {}, set()
            self.stopped.wait(1)

    def read(self):
        with socket.create_connection(("127.0.0.1", self.port), timeout=5) as mod:
            self.mod = mod
            if self.stopped.is_set():
                return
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
        # Only what the scope shows. Keys pressed and the controller's settings stay on the computer, as does anything
        # the mod may send one day.
        if name not in (b"event: map", b"event: state"):
            return
        with self.lock:
            self.kept[name] = frame
            self.send(frame)

    def tell(self, frame):
        with self.lock:
            self.own = frame
            self.send(frame)

    def send(self, frame):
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
            for frame in filter(None, (self.own, *self.kept.values())):
                viewer.put(frame)
            self.viewers.add(viewer)
            return viewer


def near(address):
    """Only this computer and private networks: nothing from the internet, should the port be forwarded."""
    return ipaddress.ip_address(address).is_private


def handler(pair, relay, page, deadline=10):
    class Handler(BaseHTTPRequestHandler):
        timeout = 10
        server_version, sys_version = "awacs", ""

        def setup(self):
            super().setup()
            # The timeout above is per read: the request as a whole gets a deadline too.
            self.late = threading.Timer(deadline, self.cut)
            self.late.start()
            # A phone that left the network takes its place with it after 15 s, not minutes. Not on Windows.
            if hasattr(socket, "TCP_USER_TIMEOUT"):
                self.connection.setsockopt(socket.IPPROTO_TCP, socket.TCP_USER_TIMEOUT, 15000)

        def cut(self):
            try:
                self.connection.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass

        def finish(self):
            self.late.cancel()
            super().finish()

        def head(self, status, kind="text/plain", length=None):
            self.send_response(status)
            self.send_header("Content-Type", kind)
            if length is not None:
                self.send_header("Content-Length", str(length))
            for name, value in (("Cache-Control", "no-store"), ("Referrer-Policy", "no-referrer"), ("X-Content-Type-Options", "nosniff"), ("X-Frame-Options", "DENY")):
                self.send_header(name, value)
            self.end_headers()

        def do_GET(self):
            self.late.cancel()
            # The Host must be the address that was reached: a web page using a name of its own (DNS rebinding) fails.
            here = "%s:%d" % self.connection.getsockname()[:2]
            if self.headers.get("Host") != here:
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
                    # In slices, so that the timeout is on progress: the map is large and Wi-Fi may be slow.
                    for start in range(0, len(frame), 65536):
                        self.wfile.write(frame[start : start + 65536])
            except OSError:
                pass
            finally:
                with relay.lock:
                    relay.viewers.discard(viewer)

        def log_message(self, *args):  # the path holds the pairing token
            pass

    return Handler


class Server(ThreadingHTTPServer):
    """As ThreadingHTTPServer, for private addresses only, with a limit on how many are talked to at once."""

    daemon_threads = True

    def __init__(self, address, handler):
        self.free = threading.BoundedSemaphore(CONNECTIONS)
        self.open, self.lock = collections.Counter(), threading.Lock()
        self.lines = set()
        super().__init__(address, handler)

    def verify_request(self, request, client):
        return near(client[0])

    def process_request(self, request, client):
        with self.lock:
            if self.open[client[0]] >= PER_ADDRESS or not self.free.acquire(blocking=False):
                return self.shutdown_request(request)
            self.open[client[0]] += 1
            self.lines.add(request)
        try:
            super().process_request(request, client)
        except BaseException:
            self.done(request, client)
            raise

    def process_request_thread(self, request, client):
        try:
            super().process_request_thread(request, client)
        finally:
            self.done(request, client)

    def done(self, request, client):
        with self.lock:
            self.lines.discard(request)
            self.open[client[0]] -= 1
        self.free.release()

    def cut(self):
        """Ends every connection at once, also one that is in the middle of being sent something."""
        with self.lock:
            for line in self.lines:
                try:
                    line.shutdown(socket.SHUT_RDWR)
                except OSError:
                    pass

    def handle_error(self, request, client):
        # A line that breaks is nothing to report; no traceback a stranger can cause at will.
        if not isinstance(error := sys.exc_info()[1], OSError):
            print(f"share: {type(error).__name__}", file=sys.stderr)


def address():
    """The address of this computer in the home network, or None without a network; nothing is sent to find it."""
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as line:
        try:
            # An address reserved for examples: it takes the default route, and no VPN's 10.x route.
            line.connect(("192.0.2.1", 1))
            return line.getsockname()[0]
        except OSError:
            return None


def qr(url):
    """The address as a QR code, to show in a page without building markup from it."""
    import segno

    return segno.make(url).svg_data_uri(scale=6, border=4, light="#fff")


shared, switching, told = None, threading.Lock(), b""


def switch(on, token, eyes=None, home=None, port=PORT, mod_port=MOD_PORT, page=PAGE):
    """Sharing on or off; None only asks. {} when off, the address and its code when on, or why it cannot."""
    global shared, told
    with switching:
        if eyes is not None:
            told = b"event: bullseye\ndata: " + json.dumps(eyes).encode() + b"\n\n"
            if shared:
                shared[1].tell(told)
        if on is False and shared:
            server, relay, _ = shared
            relay.stop()
            server.shutdown()
            server.server_close()
            server.cut()
            shared = None
        if on and not shared:
            home = home or address()
            if not home or not near(home):
                return {"error": "No home network found."}
            if not page.is_file():
                return {"error": "No built page: run pnpm build."}
            pair, relay = secrets.token_hex(24), Relay(token, mod_port)
            try:
                server = Server((home, port), handler(pair, relay, page))
            except OSError:
                return {"error": f"Port {port} is taken. Is share.py still running?"}
            url = f"http://{home}:{server.server_port}/#{pair}"
            try:
                answer = {"url": url, "qr": qr(url)}
            except Exception as error:
                server.server_close()
                return {"error": f"No QR code: {type(error).__name__}."}
            relay.own = told
            for run in (relay.run, server.serve_forever):
                threading.Thread(target=run, daemon=True).start()
            shared = server, relay, answer
        return shared[2] if shared else {}


def check():
    frames = b'event: map\ndata: "m"\n\nevent: state\ndata: 1\n\n'
    # The mod's first comment, a key on the computer and the controller's settings: no phone gets them.
    private = b':\n\nevent: ask\ndata: "bogey"\n\nevent: settings\ndata: {"you":"Viper"}\n\n'
    send = queue.Queue()

    # The mod's side of it, as Server.cs answers.
    mod = socket.create_server(("127.0.0.1", 0))

    def play():
        line, _ = mod.accept()
        request = line.recv(1000)
        assert request.startswith(b"GET /modtoken ") and b"Origin: null" in request
        line.sendall(b"HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\n\r\n" + private + frames)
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
        server = Server(("127.0.0.1", 0), handler("pair", relay, page, deadline=0.5))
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
        assert not server.verify_request(None, ("8.8.8.8", 1))  # refused before it takes a place
        # One that sends its request drop by drop is cut off, and one address cannot take every place.
        time.sleep(0.2)  # the requests above are done with
        slow = [socket.create_connection(("127.0.0.1", server.server_port), timeout=5) for _ in range(PER_ADDRESS)]
        for line in slow:
            line.sendall(b"GET / HT")
        time.sleep(0.2)
        assert server.open["127.0.0.1"] == PER_ADDRESS
        with socket.create_connection(("127.0.0.1", server.server_port), timeout=5) as one_more:
            assert one_more.recv(1) == b""
        for _ in range(8):
            time.sleep(0.2)
            for line in slow:
                try:
                    line.send(b"T")
                except OSError:
                    pass
        assert server.open["127.0.0.1"] == 0, "a dribbling request was not cut off"
        for line in slow:
            line.close()
        viewers = [get("/events/pair") for _ in range(VIEWERS)]
        assert viewers[0].read(len(frames)) == frames  # a late viewer gets the map and the last state
        assert get("/events/pair").status == 503  # full
        send.put(private + b"event: state\ndata: 2\n\n")
        assert viewers[1].read(len(frames) + 22) == frames + b"event: state\ndata: 2\n\n"
        # The switch on the scope: on gives the address and its code, off closes the port.
        global qr
        qr = lambda url: "code of " + url
        assert switch(None, "modtoken") == {}
        on = switch(True, "modtoken", home="127.0.0.1", port=0, mod_port=mod.getsockname()[1], page=page)
        assert on["url"].startswith("http://127.0.0.1:") and len(on["url"].split("#")[1]) == 48 and on["qr"] == "code of " + on["url"]
        assert switch(True, "modtoken") == on == switch(None, "modtoken")
        opened = int(on["url"].split(":")[2].split("/")[0])
        assert switch(False, "modtoken") == {} == switch(None, "modtoken")
        with socket.socket() as line:
            assert line.connect_ex(("127.0.0.1", opened)) != 0, "the port stayed open"
        assert "error" in switch(True, "modtoken", home="8.8.8.8", page=page)
        # No QR code, no sharing: the switch never shows off while the port is open.
        def broken(url):
            raise ModuleNotFoundError("segno")

        qr = broken
        assert "error" in switch(True, "modtoken", home="127.0.0.1", port=0, mod_port=mod.getsockname()[1], page=page)
        assert switch(None, "modtoken") == {}
        # Off cuts a viewer that does not read, rather than sending it what is still queued.
        qr = lambda url: ""
        url = switch(True, "modtoken", home="127.0.0.1", port=0, mod_port=mod.getsockname()[1], page=page)["url"]
        live, relay_on = shared[0], shared[1]
        with relay_on.lock:
            relay_on.up, relay_on.kept = True, {b"map": bytes(20_000_000)}
        with socket.create_connection(("127.0.0.1", live.server_port), timeout=5) as deaf:
            deaf.sendall(f"GET /events/{url.split('#')[1]} HTTP/1.1\r\nHost: 127.0.0.1:{live.server_port}\r\n\r\n".encode())
            time.sleep(0.3)
            switch(False, "modtoken")
            time.sleep(0.3)
            assert live.open["127.0.0.1"] == 0, "off left a viewer connected"
        # The bullseye of the scope on the PC reaches a viewer that is there, and one that comes later.
        switch(True, "modtoken", {"M": {"x": 1.0, "z": 2.0}}, home="127.0.0.1", port=0, mod_port=mod.getsockname()[1], page=page)
        told = shared[1]
        told.up = True
        viewer = told.join()
        assert viewer.get(timeout=1) == b'event: bullseye\ndata: {"M": {"x": 1.0, "z": 2.0}}\n\n'
        switch(None, "modtoken", {})
        assert viewer.get(timeout=1) == b"event: bullseye\ndata: {}\n\n"
        switch(False, "modtoken")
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
        home = address()
        if not home or not near(home):
            sys.exit("no home network found: nothing to share on")
        # That address only: not every network this computer is in.
        server = Server((home, PORT), handler(pair, relay, PAGE))
        print(f"open on your phone or tablet:  http://{home}:{PORT}/#{pair}\nCtrl+C stops sharing", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
