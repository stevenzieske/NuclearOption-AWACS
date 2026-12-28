"""Is a scope tab already open? It knocks every second while it has no game. Exit 0 if a knock comes, else 1."""
import os, sys, time
from http.server import BaseHTTPRequestHandler, HTTPServer

heard = False


class Knock(BaseHTTPRequestHandler):
    timeout = 1

    def do_POST(self):
        global heard
        # "null" is what a page opened from disk sends; this only filters out ordinary web pages. A faked knock just opens no tab.
        heard = heard or (self.path == "/awacs-scope" and self.headers.get("Origin") == "null")
        self.send_response(204)
        self.end_headers()

    def log_message(self, *args):
        pass


try:
    server = HTTPServer(("127.0.0.1", int(os.environ.get("AWACS_THERE_PORT", 42683))), Knock)
except OSError:
    sys.exit(1)
server.timeout = 0.2
until = time.monotonic() + float(os.environ.get("AWACS_THERE_WAIT", 3))
while not heard and time.monotonic() < until:
    server.handle_request()
sys.exit(0 if heard else 1)
