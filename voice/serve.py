"""The controller's voice for the scope: Pocket TTS behind a server on this computer only.

uv run python serve.py                    from the voice folder; reads the token the mod wrote
python3 serve.py --check                  needs nothing: tests the server with a tone in place of the model

POST /<token> with JSON {"text", "voice", "kind"} answers with a WAV.
"""
import base64, hmac, json, math, os, sys, threading, urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from bakeoff import delivery, shape, wav

PORT = 42681
VOICES = ("mary", "eve", "michael", "george")
TOKEN_FILE = Path(os.environ.get("AWACS_TOKEN_FILE") or Path.home() / ".local/share/Steam/steamapps/common/Nuclear Option/BepInEx/config/NuclearOptionAwacs.token.txt")


def handler(token, speak, port):
    lock = threading.Lock()  # one sentence at a time through the model
    hosts = {f"127.0.0.1:{port}", f"localhost:{port}"}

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
                if not 0 < length <= 4000:
                    return self.answer(413)
                ask = json.loads(self.rfile.read(length))
                text, voice, kind = str(ask["text"]), str(ask["voice"]), str(ask["kind"])
            except (ValueError, KeyError, TypeError):
                return self.answer(400)
            if voice not in VOICES or not 0 < len(text) <= 600:
                return self.answer(400)
            with lock:
                sound = speak(text, voice, kind)
            self.answer(200, sound, "audio/wav")

        def log_message(self, *args):  # the path holds the token
            pass

    return Handler


def pocket():
    from pocket_tts import TTSModel

    model = TTSModel.load_model()
    states = {name: model.get_state_for_audio_prompt(name) for name in VOICES}
    count = [0]

    def speak(text, voice, kind):
        count[0] += 1
        _, tempo, pitch, _ = delivery(count[0], kind)
        # shortcut: the whole call is made before it is sent (about a sixth of its length); stream it if that delay is felt.
        samples = [s for chunk in model.generate_audio_stream(states[voice], text) for s in chunk.tolist()]
        return base64.b64decode(wav(shape(samples, model.sample_rate, tempo, pitch), model.sample_rate))

    speak("Magic, radio check.", "mary", "picture")
    return speak


def serve(token, speak, port=PORT):
    server = ThreadingHTTPServer(("127.0.0.1", port), None)
    server.RequestHandlerClass = handler(token, speak, server.server_port)
    return server


def check():
    tone = base64.b64decode(wav([0.2 * math.sin(i / 5) for i in range(800)], 8000))
    server = serve("secret", lambda text, voice, kind: tone, 0)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{server.server_port}/"

    def post(path="secret", origin="null", body={"text": "Hi", "voice": "eve", "kind": "threat"}, host=None):
        headers = {"Origin": origin, **({"Host": host} if host else {})}
        try:
            with urllib.request.urlopen(urllib.request.Request(url + path, json.dumps(body).encode(), headers)) as reply:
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
    server.shutdown()
    print("ok: the voice server answers the scope and nobody else")


if __name__ == "__main__":
    if "--check" in sys.argv:
        check()
    else:
        os.environ.setdefault("HF_HUB_DISABLE_TELEMETRY", "1")
        if not TOKEN_FILE.is_file():
            sys.exit(f"no token at {TOKEN_FILE}: start the game with the mod once, or set AWACS_TOKEN_FILE")
        server = serve(TOKEN_FILE.read_text().strip(), pocket())
        print(f"voice ready on 127.0.0.1:{PORT}", flush=True)
        server.serve_forever()
