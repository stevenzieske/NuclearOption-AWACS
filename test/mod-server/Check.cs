using System;
using System.Net.Sockets;
using System.Text;
using System.Threading;
using NuclearOptionAwacs;

const int port = 42681;
const string token = "secret";
var server = new Server(token, port);
server.Start();

(TcpClient, string) Ask(string headers, string path = token)
{
    var client = new TcpClient("127.0.0.1", port) { ReceiveTimeout = 4000 };
    var bytes = Encoding.ASCII.GetBytes($"GET /{path} HTTP/1.1\r\n" + headers);
    client.GetStream().Write(bytes, 0, bytes.Length);
    return (client, Read(client));
}

string Read(TcpClient client)
{
    var buffer = new byte[4096];
    try { return Encoding.ASCII.GetString(buffer, 0, client.GetStream().Read(buffer, 0, buffer.Length)); }
    catch (System.IO.IOException) { return ""; }
}

void Check(bool ok, string what)
{
    Console.WriteLine((ok ? "ok   " : "FAIL ") + what);
    if (!ok) Environment.ExitCode = 1;
}

var own = $"Host: 127.0.0.1:{port}\r\n";
server.Publish("state", "{\n\"a\":1}", true);
var (page, head) = Ask(own + "Origin: null\r\n\r\n");
Check(head.StartsWith("HTTP/1.1 200"), "a page opened from a file is let in");
Check((head + (head.Contains("data:") ? "" : Read(page))).Contains("event: state\ndata: { \"a\":1}\n\n"), "a late page gets the kept state, on one line");
Check(Ask(own + "Origin: null\r\n\r\n", "wrong").Item2.StartsWith("HTTP/1.1 403"), "a wrong token is refused");
Check(Ask(own + "Origin: https://example.com\r\n\r\n").Item2.StartsWith("HTTP/1.1 403"), "a request with a website Origin is refused");
Check(Ask(own + "\r\n").Item2.StartsWith("HTTP/1.1 403"), "a request without Origin is refused");
Check(Ask($"Host: evil.example:{port}\r\nOrigin: null\r\n\r\n").Item2.StartsWith("HTTP/1.1 403"), "a foreign Host is refused");
Check(Ask(own + "Origin: null\r\nX: " + new string('a', 9000)).Item2 == "", "an endless header is dropped");
// Pages that were closed while nothing was published must not use up the places.
page.Close();
for (var i = 0; i < 4; i++) Ask(own + "Origin: null\r\n\r\n").Item1.Close();
Thread.Sleep(200);
Check(Ask(own + "Origin: null\r\n\r\n").Item2.StartsWith("HTTP/1.1 200"), "closed pages free their place");
server.Stop();
