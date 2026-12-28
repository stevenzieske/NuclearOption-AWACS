"""The controller's voice for the scope: Pocket TTS behind a server on this computer only.

uv run python serve.py                    from the voice folder; reads the token the mod wrote
python3 serve.py --check                  needs nothing: tests the server with a tone in place of the model

POST /<token> with JSON {"text", "voice", "kind"} answers with a WAV.
With {"share": true|false|null} it switches the scope for phones on or off, or says whether it is (share.py).
With {"watch": <id>, "sound": <WAV in base64>} it keeps the connection open and plays that sound once the
caller is gone (a closed tab can play nothing), unless {"release": <id>} came first.
"""
import base64, hmac, json, math, os, select, socket, subprocess, sys, threading, time, urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from bakeoff import delivery, shape, wav

PORT = 42681
VOICES = ("mary", "eve", "michael", "george")
STEAM = Path(os.environ.get("ProgramFiles(x86)", "C:/Program Files (x86)")) / "Steam" if os.name == "nt" else Path.home() / ".local/share/Steam"
TOKEN_FILE = Path(os.environ.get("AWACS_TOKEN_FILE") or STEAM / "steamapps/common/Nuclear Option/BepInEx/config/NuclearOptionAwacs.token.txt")


def play(sound):
    """Through the computer's own output: the page that would have played it is gone."""
    done = subprocess.run(["ffplay", "-nodisp", "-autoexit", "-loglevel", "error", "-f", "wav", "-i", "pipe:0"], input=sound, timeout=30, check=False)
    # Under Steam this lands in logs/console-linux.txt: a goodbye nobody heard can be traced there.
    print(f"goodbye played, ffplay ended with {done.returncode}", flush=True)


def bullseyes(eyes):
    """The bullseye of each map as the scope sends it, rebuilt from what was checked: it goes on to other devices."""
    if eyes is None:
        return None
    if not isinstance(eyes, dict) or len(eyes) > 50 or any(len(name) > 100 for name in eyes):
        raise ValueError("not bullseyes")
    out = {name: {"x": float(at["x"]), "z": float(at["z"])} for name, at in eyes.items()}
    if not all(math.isfinite(v) for at in out.values() for v in at.values()):
        raise ValueError("not a position")
    return out


def share(on, token, eyes):
    from share import switch  # which imports from this module

    return switch(on, token, eyes)


def handler(token, speak, port, play=play, share=share):
    lock = threading.Lock()  # one sentence at a time through the model
    hosts = {f"127.0.0.1:{port}", f"localhost:{port}"}
    watching = [None]  # the id of the one page whose leaving is announced
    released = set()

    class Handler(BaseHTTPRequestHandler):
        timeout = 10  # a client that stops sending does not keep its thread

        def answer(self, status, body=b"", kind="text/plain"):
            self.send_response(status)
            # "null" is what a page opened from disk sends; only that page may read the answer.
            self.send_header("Access-Control-Allow-Origin", "null")
            self.send_header("Content-Type", kind)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_POST(self):
            # Host stops DNS rebinding, Origin other web pages, the token everything else.
            if self.headers.get("Host") not in hosts or self.headers.get("Origin") != "null" or not hmac.compare_digest(self.path.encode(), b"/" + token.encode()):
                return self.answer(403)
            try:
                length = int(self.headers.get("Content-Length", 0))
                if not 0 < length <= 2_000_000:  # a sound to hold is large; a sentence is checked below
                    return self.answer(413)
                ask = json.loads(self.rfile.read(length))
                if "release" in ask:
                    released.add(str(ask["release"]))
                    if watching[0] == str(ask["release"]):
                        watching[0] = None
                    return self.answer(204)
                if "share" in ask:
                    if ask["share"] not in (True, False, None):
                        return self.answer(400)
                    return self.answer(200, json.dumps(share(ask["share"], token, bullseyes(ask.get("eyes")))).encode(), "application/json")
                if "watch" in ask:
                    return self.watch(str(ask["watch"]), base64.b64decode(str(ask["sound"]), validate=True))
                text, voice, kind = str(ask["text"]), str(ask["voice"]), str(ask["kind"])
            except (ValueError, KeyError, TypeError, OverflowError, RecursionError):
                return self.answer(400)
            if voice not in VOICES or not 0 < len(text) <= 600:
                return self.answer(400)
            # The scope hangs up when something more urgent comes: stop then, so that call is not kept waiting.
            stop, done = threading.Event(), threading.Event()

            def watch():
                while not done.wait(0.05):
                    if select.select([self.connection], [], [], 0)[0] and not self.connection.recv(1, socket.MSG_PEEK):
                        return stop.set()

            watcher = threading.Thread(target=watch, daemon=True)
            watcher.start()
            try:
                with lock:
                    sound = None if stop.is_set() else speak(text, voice, kind, stop)
            finally:
                done.set()
                watcher.join()
            if stop.is_set():
                self.close_connection = True
                return
            self.answer(200, sound, "audio/wav")

        def watch(self, page, sound):
            watching[0] = None if page in released else page
            # No length, so the caller's request stays open until one side goes.
            self.send_response(200)
            self.send_header("Access-Control-Allow-Origin", "null")
            self.end_headers()
            self.close_connection = True
            while watching[0] == page:
                try:
                    if select.select([self.connection], [], [], 0.2)[0] and not self.connection.recv(1, socket.MSG_PEEK):
                        break
                except OSError:
                    break
            if watching[0] != page:  # released, or a newer page took over
                return
            watching[0] = None
            print("the scope is gone: saying goodbye", flush=True)
            play(sound)

        def log_message(self, *args):  # the path holds the token
            pass

    return Handler


def pocket():
    from pocket_tts import TTSModel

    model = TTSModel.load_model()
    states = {name: model.get_state_for_audio_prompt(name) for name in VOICES}
    count = [0]

    def speak(text, voice, kind, stop=None):
        count[0] += 1
        _, tempo, pitch, _ = delivery(count[0], kind)
        # shortcut: the whole call is made before it is sent (about a sixth of its length); stream it if that delay is felt.
        samples = [s for chunk in model.generate_audio_stream(states[voice], text, stop=stop) for s in chunk.tolist()]
        return base64.b64decode(wav(shape(samples, model.sample_rate, tempo, pitch), model.sample_rate))

    speak("Magic, radio check.", "mary", "picture")
    return speak


def serve(token, speak, port=PORT, play=play, share=share):
    server = ThreadingHTTPServer(("127.0.0.1", port), None)
    server.RequestHandlerClass = handler(token, speak, server.server_port, play, share)
    return server


def check():
    tone = base64.b64decode(wav([0.2 * math.sin(i / 5) for i in range(800)], 8000))
    stopped = threading.Event()

    def speak(text, voice, kind, stop):
        if text == "long" and stop.wait(5):
            stopped.set()
        return tone

    played, heard = [], threading.Event()
    asked = []
    server = serve("secret", speak, 0, lambda sound: (played.append(sound), heard.set()), lambda on, token, eyes: (asked.append((on, token, eyes)), {"url": "u"})[1])
    threading.Thread(target=server.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{server.server_port}/"

    def post(path="secret", origin="null", body={"text": "Hi", "voice": "eve", "kind": "threat"}, host=None):
        headers = {"Origin": origin, **({"Host": host} if host else {})}
        try:
            with urllib.request.urlopen(urllib.request.Request(url + path, body if isinstance(body, bytes) else json.dumps(body).encode(), headers)) as reply:
                return reply.status, reply.read()
        except urllib.error.HTTPError as error:
            return error.code, b""

    assert post() == (200, tone)
    assert post(path="wrong")[0] == 403
    assert post(origin="https://example.com")[0] == 403
    assert post(host="evil.test")[0] == 403
    assert post(body={"text": "Hi", "voice": "someone", "kind": "x"})[0] == 400
    assert post(body={"text": "x" * 700, "voice": "eve", "kind": "x"})[0] == 400
    assert post(body=[1])[0] == 400
    assert post(body={"share": True}) == (200, b'{"url": "u"}') and post(body={"share": None})[0] == 200
    assert post(path="wrong", body={"share": True})[0] == 403 and post(body={"share": "yes"})[0] == 400
    assert asked == [(True, "secret", None), (None, "secret", None)]
    assert post(body={"share": None, "eyes": {"Map": {"x": 1, "z": -2.5, "more": 1}}})[0] == 200 and asked[-1][2] == {"Map": {"x": 1.0, "z": -2.5}}
    for bad in ([1], {"m": 1}, {"m": {"x": 1}}, {"m": {"x": "a", "z": 0}}, {"m": {"x": float("nan"), "z": 0}}, {"m": {"x": 10**400, "z": 0}}, {"m" * 101: {"x": 0, "z": 0}}):
        assert post(body={"share": None, "eyes": bad})[0] == 400, bad
    assert len(asked) == 3
    # Nesting too deep to read is a bad request, not a crash.
    assert post(body=b"[" * 100_000)[0] == 400
    def watch(page):
        body = json.dumps({"watch": page, "sound": base64.b64encode(tone).decode()})
        line = socket.create_connection(("127.0.0.1", server.server_port))
        line.sendall(f"POST /secret HTTP/1.1\r\nHost: 127.0.0.1:{server.server_port}\r\nOrigin: null\r\nContent-Length: {len(body)}\r\n\r\n{body}".encode())
        assert line.recv(100).startswith(b"HTTP/1.0 200")
        return line

    # Released first, then gone: silence. Gone without a word: the goodbye, once.
    with watch("a"):
        assert post(body={"release": "a"})[0] == 204
    assert not heard.wait(0.6)
    # A release that overtook its watch still counts.
    assert post(body={"release": "early"})[0] == 204
    with watch("early"):
        assert not heard.wait(0.6)
    with watch("b"):
        assert post(body={"release": "a"})[0] == 204 and not heard.wait(0.6)
    assert heard.wait(2) and played == [tone]
    # A caller that hangs up stops its sentence, and the next one does not wait for it.
    body = json.dumps({"text": "long", "voice": "eve", "kind": "new"})
    with socket.create_connection(("127.0.0.1", server.server_port)) as line:
        line.sendall(f"POST /secret HTTP/1.1\r\nHost: 127.0.0.1:{server.server_port}\r\nOrigin: null\r\nContent-Length: {len(body)}\r\n\r\n{body}".encode())
        time.sleep(0.2)
    start = time.perf_counter()
    assert post() == (200, tone) and stopped.is_set() and time.perf_counter() - start < 2
    server.shutdown()
    print("ok: the voice server answers the scope and nobody else")


if __name__ == "__main__":
    if "--check" in sys.argv:
        check()
    else:
        os.environ.setdefault("HF_HUB_DISABLE_TELEMETRY", "1")
        if not TOKEN_FILE.is_file():
            sys.exit(f"no token at {TOKEN_FILE}: start the game with the mod once, or set AWACS_TOKEN_FILE")
        token = TOKEN_FILE.read_text().strip()
        if len(token) != 48:  # as the mod writes it; an empty file must not open the server
            sys.exit(f"{TOKEN_FILE} does not hold a token: delete it and start the game once")
        server = serve(token, pocket())
        print(f"voice ready on 127.0.0.1:{PORT}", flush=True)
        server.serve_forever()
