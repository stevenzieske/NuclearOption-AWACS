using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Threading;

namespace NuclearOptionAwacs;

// Server-sent events on 127.0.0.1:42680, and short reports from the scope back by POST. Origin "null" also fits a sandboxed frame on a website,
// so the path must carry the token the mod wrote to the game folder.
public class Server
{
    private const int MaxClients = 4;
    private readonly List<TcpClient> clients = new List<TcpClient>();
    // Those of the listeners that are a browser: the relay for phones sends no User-Agent.
    private readonly HashSet<TcpClient> browsers = new HashSet<TcpClient>();
    private TcpListener listener;

    private readonly int port;
    private readonly string token;
    // Sent to every page that connects later, by event name: the map picture and the latest state.
    private readonly Dictionary<string, byte[]> kept = new Dictionary<string, byte[]>();
    // What the scope sent back, waiting for the game thread. Few and short, so that nobody can fill the game's memory.
    private readonly Queue<string> reports = new Queue<string>();
    private const int MaxReports = 32, MaxBody = 4096;

    public bool TryTake(out string report)
    {
        lock (reports)
        {
            report = reports.Count > 0 ? reports.Dequeue() : null;
            return report != null;
        }
    }

    public Server(string token, int port = 42680) => (this.token, this.port) = (token, port);

    public void Start()
    {
        listener = new TcpListener(IPAddress.Loopback, port);
        listener.Start();
        new Thread(Accept) { IsBackground = true }.Start();
    }

    public void Stop()
    {
        listener?.Stop();
        lock (clients)
        {
            foreach (var client in clients) client.Close();
            clients.Clear();
        }
    }

    /// <summary>How many scope tabs are open: a closed one closes its connection, which needs nothing from the page.</summary>
    public int Pages()
    {
        lock (clients)
        {
            Prune();
            return browsers.Count;
        }
    }

    // A page that left is otherwise noticed only by a failing write, and in the menu nothing is written.
    private void Prune()
    {
        for (var i = clients.Count - 1; i >= 0; i--)
            if (clients[i].Client.Poll(0, SelectMode.SelectRead) && clients[i].Available == 0) { clients[i].Close(); clients.RemoveAt(i); }
        browsers.IntersectWith(clients);
    }

    // shortcut: writes on the calling (game) thread; a stalled page costs up to 1 s once, then is dropped. Queue if it hitches.
    /// <summary>Sends an event. An empty name is a plain message; keep replaces what late pages are told.</summary>
    public void Publish(string name, string data, bool keep = false)
    {
        var bytes = Encoding.UTF8.GetBytes((name == "" ? "" : "event: " + name + "\n") + "data: " + data.Replace('\r', ' ').Replace('\n', ' ') + "\n\n");
        lock (clients)
        {
            if (keep) kept[name] = bytes;
            for (var i = clients.Count - 1; i >= 0; i--)
            {
                try { clients[i].GetStream().Write(bytes, 0, bytes.Length); }
                catch (Exception) { clients[i].Close(); clients.RemoveAt(i); }
            }
        }
    }

    private void Accept()
    {
        while (true)
        {
            TcpClient client;
            try { client = listener.AcceptTcpClient(); }
            catch (Exception) { return; }
            try { Greet(client); }
            catch (Exception) { client.Close(); }
        }
    }

    private void Greet(TcpClient client)
    {
        client.ReceiveTimeout = client.SendTimeout = 1000;
        var stream = client.GetStream();
        // A fixed buffer and a deadline: a client can neither fill memory nor hold up the others.
        var buffer = new byte[8192];
        var length = 0;
        var clock = Stopwatch.StartNew();
        var request = "";
        while (!request.Contains("\r\n\r\n"))
        {
            var read = length < buffer.Length && clock.ElapsedMilliseconds < 2000 ? stream.Read(buffer, length, buffer.Length - length) : 0;
            if (read == 0) { client.Close(); return; }
            request = Encoding.ASCII.GetString(buffer, 0, length += read);
        }
        string origin = null, host = null;
        var browser = false;
        var path = request.StartsWith("GET /" + token + " ", StringComparison.Ordinal);
        var post = request.StartsWith("POST /" + token + " ", StringComparison.Ordinal);
        var size = -1;
        // The header block only: a body that came along must not pose as headers.
        var from = request.IndexOf("\r\n\r\n", StringComparison.Ordinal) + 4;
        foreach (var line in request.Substring(0, from).Split('\n'))
        {
            if (line.StartsWith("Origin:", StringComparison.OrdinalIgnoreCase)) origin = line.Substring(7).Trim();
            if (line.StartsWith("Host:", StringComparison.OrdinalIgnoreCase)) host = line.Substring(5).Trim();
            if (line.StartsWith("User-Agent:", StringComparison.OrdinalIgnoreCase)) browser = true;
            if (line.StartsWith("Content-Length:", StringComparison.OrdinalIgnoreCase) && !int.TryParse(line.Substring(15).Trim(), out size)) size = -1;
        }
        // The Host check stops DNS rebinding.
        var ours = origin == "null" && (host == "127.0.0.1:" + port || host == "localhost:" + port);
        // A report takes no place among the listening pages.
        if (post)
        {
            var taken = ours && size >= 0 && size <= MaxBody && from + size <= buffer.Length;
            while (taken && length < from + size)
            {
                var read = clock.ElapsedMilliseconds < 2000 ? stream.Read(buffer, length, buffer.Length - length) : 0;
                if (read == 0) taken = false;
                length += read;
            }
            if (taken)
                lock (reports)
                {
                    while (reports.Count >= MaxReports) reports.Dequeue();
                    reports.Enqueue(Encoding.UTF8.GetString(buffer, from, size));
                }
            var answer = Encoding.ASCII.GetBytes((taken ? "HTTP/1.1 204 No Content\r\nAccess-Control-Allow-Origin: null" : "HTTP/1.1 403 Forbidden\r\nContent-Length: 0") + "\r\nConnection: close\r\n\r\n");
            stream.Write(answer, 0, answer.Length);
            client.Close();
            return;
        }
        var allowed = path && ours;
        lock (clients)
        {
            Prune();
            allowed = allowed && clients.Count < MaxClients;
            // The empty comment at its end: Firefox takes the stream as open only once something of it arrives.
            var head = allowed
                ? "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nCache-Control: no-store\r\nAccess-Control-Allow-Origin: null\r\n\r\n:\n\n"
                : "HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n";
            var bytes = Encoding.ASCII.GetBytes(head);
            stream.Write(bytes, 0, bytes.Length);
            if (allowed) foreach (var last in kept.Values) stream.Write(last, 0, last.Length);
            if (allowed) clients.Add(client);
            else client.Close();
            if (allowed && browser) browsers.Add(client);
        }
    }
}
