using System;
using System.Net.Sockets;
using System.Text;
using System.Threading;
using BepInEx.Configuration;
using Newtonsoft.Json.Linq;
using NuclearOptionAwacs;

// Not a port of the mod or the voice service: both may be running.
const int port = 42781;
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
// Before a mission there is nothing to send, and Firefox takes a stream as open only once something of it arrives.
var (early, first) = Ask(own + "Origin: null\r\n\r\n");
if (first.EndsWith("\r\n\r\n")) first += Read(early);
Check(first.EndsWith("\r\n\r\n:\n\n"), "a page that comes before any mission is sent something at once");
early.Close();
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
// The menu button asks whether a scope tab is open: browsers only, not the relay for phones, and not one that left.
var fresh = new Server(token, port + 1);
fresh.Start();
TcpClient Listen(string agent)
{
    var client = new TcpClient("127.0.0.1", port + 1) { ReceiveTimeout = 4000 };
    var bytes = Encoding.ASCII.GetBytes($"GET /{token} HTTP/1.1\r\nHost: 127.0.0.1:{port + 1}\r\nOrigin: null\r\n{agent}\r\n");
    client.GetStream().Write(bytes, 0, bytes.Length);
    Read(client);
    Thread.Sleep(100);
    return client;
}
Listen("");
Check(fresh.Pages() == 0, "the relay for phones is no scope tab");
var tab = Listen("User-Agent: Mozilla/5.0\r\n");
Check(fresh.Pages() == 1, "a browser that listens is one");
tab.Close();
Thread.Sleep(100);
Check(fresh.Pages() == 0, "a closed tab is gone at once, with nothing sent to it");
fresh.Stop();
// The page's way back: same token, Origin and Host, and only a short body.
string Post(string body, string path = token, string origin = "null", string claimed = null)
{
    var client = new TcpClient("127.0.0.1", port) { ReceiveTimeout = 4000 };
    var content = Encoding.UTF8.GetBytes(body);
    var head = Encoding.ASCII.GetBytes($"POST /{path} HTTP/1.1\r\n{own}Origin: {origin}\r\nContent-Length: {claimed ?? content.Length.ToString()}\r\n\r\n");
    client.GetStream().Write(head, 0, head.Length);
    client.GetStream().Write(content, 0, content.Length);
    return Read(client);
}

for (var i = 0; i < 4; i++) Ask(own + "Origin: null\r\n\r\n");
Check(Post("{\"picture\":\"Groupé\"}").StartsWith("HTTP/1.1 204"), "a report is taken, also with every place filled");
Check(server.TryTake(out var taken) && taken == "{\"picture\":\"Groupé\"}" && !server.TryTake(out _), "the report arrives whole, once");
Check(Post("{}", "wrong").StartsWith("HTTP/1.1 403"), "a report with a wrong token is refused");
Check(Post("{}", token, "https://example.com").StartsWith("HTTP/1.1 403"), "a report from a website is refused");
Check(!Post(new string('a', 5000)).StartsWith("HTTP/1.1 204"), "a long report is refused");
Check(!Post("{}", claimed: "-1").StartsWith("HTTP/1.1 204") && !server.TryTake(out _), "a false length is refused");
for (var i = 0; i < 40; i++) Post("{}");
var waiting = 0;
while (server.TryTake(out _)) waiting++;
Check(waiting == 32, "reports nobody reads do not pile up");

Check(Dial.Sector(0, 1, 6) == 0 && Dial.Sector(1, 0, 4) == 1 && Dial.Sector(0, -1, 6) == 3 && Dial.Sector(-1, 0, 4) == 3 && Dial.Sector(0.1, 0.1, 6) == -1, "a direction points at its entry, the middle at none");
Check(Dial.Box(true, false, true, true, "No voice", "Picture") == "No voice\nPicture" && Dial.Box(true, false, true, true, "No voice", "") == "No voice" && Dial.Box(true, false, true, true, null, "Picture") == "Picture", "the box says the problem above the picture");
Check(string.IsNullOrEmpty(Dial.Box(true, false, true, true, "", null)), "nothing to say, no box");
Check(Dial.Box(true, false, false, true, "No voice", "Picture") == "Scope not connected" && Dial.Box(true, false, false, false, null, null) == null, "a scope is missed only after it was there");
Check(Dial.Box(true, true, false, false, null, null) == "Scope not connected" && Dial.Box(false, true, false, false, null, null) == "Scope not connected", "with the wheel open it is missed in any case");
Check(Dial.Box(false, true, true, true, "No voice", "Picture") == "No voice" && Dial.Box(false, false, true, true, "No voice", "Picture") == null, "switched off, the box says the problem while the wheel is open, and nothing else");
var grip = new Grip();
Check(grip.Update(true, 0) == Grip.Act.Open && grip.Update(true, 0.5) == Grip.Act.None && grip.Update(false, 1) == Grip.Act.Choose && !grip.Open, "held and let go chooses");
Check(grip.Update(true, 2) == Grip.Act.Open && grip.Update(false, 2.1) == Grip.Act.None && grip.Open && grip.Update(true, 3) == Grip.Act.Choose && !grip.Open && grip.Update(false, 3.1) == Grip.Act.None, "tapped stays open until pressed again");
grip.Update(true, 4);
grip.Update(false, 5);
grip.Stay();
Check(grip.Open && grip.Update(false, 6) == Grip.Act.None && grip.Update(true, 7) == Grip.Act.Choose, "after a ring of its own it waits for the next press");
// Sent in one piece, so that the body is there while the headers are read.
var sly = "{}\nOrigin: null\n";
var one = new TcpClient("127.0.0.1", port) { ReceiveTimeout = 4000 };
var all = Encoding.ASCII.GetBytes($"POST /{token} HTTP/1.1\r\n{own}Origin: https://example.com\r\nContent-Length: {sly.Length}\r\n\r\n{sly}");
one.GetStream().Write(all, 0, all.Length);
Check(Read(one).StartsWith("HTTP/1.1 403") && !server.TryTake(out _), "a body cannot pose as headers");

var blocked = new Grip();
blocked.Update(true, 0);
blocked.Close(held: false);
Check(blocked.Update(true, 1) == Grip.Act.Open, "after a block, the next press opens");
blocked.Close(held: true);
Check(blocked.Update(true, 2) == Grip.Act.None, "a button still down after a block opens nothing");
server.Stop();

// Your own aircraft shot down
var loss = new Wreck();
Check(!loss.Update(null), "before the first aircraft nothing is hidden");
Check(!loss.Update(true) && loss.Update(false), "hidden once the aircraft is lost");
Check(loss.Update(null), "still hidden once the game took it away");
Check(!loss.Update(true), "back with a new aircraft");
loss.Update(false); loss.Forget();
Check(!loss.Is, "a new mission starts over");

// The Start scope button, and the tab left open from the last game.
var asking = System.IO.Path.GetTempFileName();
string Asked() { var line = System.IO.File.Exists(asking) ? System.IO.File.ReadAllText(asking) : null; System.IO.File.Delete(asking); return line; }
Asked();
var open = false;
var button = new MenuButton(asking, () => open);
button.Update(0);
Check(Asked() == null && button.Label == "START SCOPE" && button.Usable, "with no tab open nothing starts by itself");
open = true;
button.Update(1);
Check(Asked() == "voice\n", "a tab that connects by itself gets its voice, without a click");
button.Update(2);
Check(button.Label == "CONNECTED" && !button.Usable, "then nothing is left to press");
open = false; button.Update(3); open = true; button.Update(4);
Check(Asked() == null, "asked once in a game");
var second = new MenuButton(asking, () => open = false);
second.Update(0);
second.Click();
Check(Asked() == "tab\n" && second.Label == "STARTING", "a click without a tab opens one");
var alone = new MenuButton(asking, () => true);
alone.Update(0);
alone.Update(6);
Check(Asked() == null && alone.Label == "CONNECTED" && alone.Usable, "without the start script the request is taken back, and the button stays");
alone.Update(7);
Check(Asked() == null, "and it is not asked again and again");

// The controller's settings: what the page is told, and the one time it hands over its own.
var folder = System.IO.Directory.CreateTempSubdirectory().FullName;
Settings Load(string name) => new Settings(new ConfigFile(System.IO.Path.Combine(folder, name), true));
var settings = Load("a.cfg");
var sent = 0;
settings.Changed += () => sent++;
var start = JObject.Parse(settings.Json());
Check((bool)start["adopt"] && (string)start["voice"] == "mary" && ((JArray)start["off"]).Count == 0 && start["texts"].ToString(Newtonsoft.Json.Formatting.None) == "[\"picture\"]" && (int)start["levels"]["volume"] == 80 && (int)start["threat"] == 15, "the page is told the defaults, and to hand over its own");
settings.Threat.Value = 20;
Check(sent == 1 && (int)JObject.Parse(settings.Json())["threat"] == 20, "a change is told");
Check(!settings.Import("{\"page\":\"p\",\"voiceOn\":true}") && !settings.Import("{\"import\":5}") && (bool)JObject.Parse(settings.Json())["adopt"], "an ordinary report hands nothing over");
Check(settings.Import("""
{"page":"p","import":{"voice":"satan","you":" Cobra\u0007 two\n","us":"01234567890123456789012345678901234","levels":{"volume":900,"hiss":"5","cabin":12.4,"other":1},
"off":["sam","nonsense",3],"texts":["threat"],"threat":99,"merge":-4,"bingo":1e999,"every":{"minutes":0.2,"spread":2.5},"tripwire":{"on":true,"miles":60},"varied":"no","urgency":false,"ground":1,"Enabled":false}}
"""), "the page's settings are taken");
var got = JObject.Parse(settings.Json());
Check(sent == 2 && got["adopt"] == null, "once, told in one go");
Check((string)got["voice"] == "mary" && (string)got["you"] == "Cobra two" && ((string)got["us"]).Length == 30, "only a known voice, and clean callsigns");
Check((int)got["levels"]["volume"] == 100 && (int)got["levels"]["hiss"] == 30 && (int)got["levels"]["cabin"] == 12 && (int)got["merge"] == 1 && (int)got["bingo"] == 25, "numbers are kept in their range");
Check((int)got["threat"] == 20, "what was set in the game stays");
Check(got["off"].ToString(Newtonsoft.Json.Formatting.None) == "[\"sam\"]" && got["texts"].ToString(Newtonsoft.Json.Formatting.None) == "[\"threat\"]", "only known calls");
Check((double)got["every"]["minutes"] == 1 && (double)got["every"]["spread"] == 2.5 && (bool)got["tripwire"]["on"] && (int)got["tripwire"]["miles"] == 60 && (bool)got["varied"] && !(bool)got["urgency"] && !(bool)got["ground"], "the rest, each of its type");
Check(settings.Import("{\"import\":{\"bingo\":50}}") && (int)JObject.Parse(settings.Json())["bingo"] == 25 && sent == 2, "a later one is ignored");
Check(JToken.DeepEquals(JObject.Parse(Load("a.cfg").Json()), got), "they are there after a restart");
settings.Type(settings.You, "  ");
Check(settings.You.Value == "Viper one one", "an empty callsign is the default");
void Steps(int from, int by, int to)
{
    settings.Threat.Value = from;
    Settings.StepMiles(settings.Threat, by);
    Check(settings.Threat.Value == to, $"{from} nm steps to {to}");
}
Steps(9, 1, 10); Steps(10, 1, 15); Steps(12, 1, 15); Steps(12, -1, 10); Steps(15, -1, 10); Steps(10, -1, 9); Steps(2, -1, 2); Steps(200, 1, 200);
settings.Every.Value = 1.5f;
Settings.StepMinutes(settings.Every, -1);
Settings.StepMinutes(settings.Every, -1);
Check(settings.Every.Value == 1, "minutes step by halves, down to the least");
System.IO.Directory.Delete(folder, true);
