using System;
using System.Collections.Generic;
using System.Linq;
using BepInEx.Configuration;
using HarmonyLib;
using Newtonsoft.Json.Linq;
using Rewired;
using UnityEngine;

namespace NuclearOptionAwacs;

/// <summary>
/// The AWACS wheel and the text of the last picture, drawn over the game. The settings and texts live in the scope
/// page: the wheel sends it commands on the stream and shows what the page last reported.
/// </summary>
internal sealed class Wheel
{
    private sealed class Entry
    {
        public string Label, Icon;
        public Action Do;
        public bool Usable = true;
        /// <summary>The wheel stays open after it: another ring, or a step one may want to repeat.</summary>
        public bool Stays;
    }

    // In the order of icons.png, as icons.py draws it.
    private static readonly string[] Icons = { "bogey", "declare", "picture", "voice", "calls", "scope", "power", "gender", "volup", "voldown", "urgent", "chat", "threat", "tripwire", "sam", "checkin", "tower", "ground", "zoomin", "zoomout", "centre", "bullseye", "panel", "back" };
    private static readonly int[] Ranges = { 5, 10, 20, 40, 80 };
    /// <summary>Seconds without a report after which the scope counts as gone.</summary>
    private const float Fresh = 12;

    public static bool IsOpen { get; private set; }

    private readonly Action<string> send;
    private readonly ConfigEntry<string> control;
    private readonly ConfigEntry<KeyCode> key;
    private readonly ConfigEntry<bool> panel;
    private readonly Grip grip = new Grip();
    private JObject state = new JObject();
    private float heard = float.NegativeInfinity;
    private string page = "main";
    private Vector2 pointer;
    private int chosen = -1;
    private bool capturing;
    private ControlsMenu controls;
    private float look;
    private Texture2D icons, disc;
    private GUIStyle label, words;

    public Wheel(ConfigFile config, Action<string> send)
    {
        this.send = send;
        control = config.Bind("Menu", "Control", "", "The button that opens the AWACS wheel. Set it in the game's Controls settings.");
        key = config.Bind("Menu", "Key", KeyCode.None, "A keyboard key that opens the wheel too, should the button in the settings not do.");
        panel = config.Bind("Menu", "PictureText", true, "The last picture call as text, top right.");
    }

    private bool Connected => Time.unscaledTime - heard < Fresh;

    /// <summary>What the page reports: the parts it has, merged; another page starts over.</summary>
    public void Heard(string report)
    {
        var told = JObject.Parse(report);
        if ((string)told["page"] != (string)state["page"])
        {
            // Of two pages the one that speaks counts.
            if (Connected && On("voiceOn") && !((bool?)told["voiceOn"] ?? false)) return;
            state = new JObject();
        }
        foreach (var part in told.Properties()) state[part.Name] = part.Value;
        heard = Time.unscaledTime;
    }

    public static void Patch(Harmony harmony)
    {
        // While the wheel is open the mouse and stick are its own: the view and the virtual joystick stay put.
        harmony.Patch(AccessTools.Method(typeof(RadialMenuMain), "IsInUse"), postfix: new HarmonyMethod(typeof(Wheel), nameof(InUse)));
        harmony.Patch(AccessTools.Method(AccessTools.TypeByName("CameraOrbitState"), "Inputs"), prefix: new HarmonyMethod(typeof(Wheel), nameof(Look)));
    }

    private static void InUse(ref bool __result) => __result |= IsOpen;
    private static bool Look() => !IsOpen;

    private static bool Away => (CursorManager.GetFlags() & (CursorFlags.GameMenu | CursorFlags.SelectionMenu | CursorFlags.Dialogue | CursorFlags.Chat | CursorFlags.NotInGame | CursorFlags.Loading | CursorFlags.EmptyScene)) != 0;

    /// <summary>Every frame. flying: in a mission, so there is something to ask and set.</summary>
    public void Update(bool flying)
    {
        if (Time.unscaledTime >= look)
        {
            look = Time.unscaledTime + 0.5f;
            controls = UnityEngine.Object.FindAnyObjectByType<ControlsMenu>();
        }
        if (capturing) { Capture(); return; }
        if (!flying || controls != null || Away || NuclearOption.MissionEditorScripts.InputFieldChecker.InsideInputField || (!grip.Open && RadialMenuMain.IsInUse()))
        {
            grip.Close(Held());
            IsOpen = false;
            return;
        }
        var act = grip.Update(Held(), Time.unscaledTime);
        if (act == Grip.Act.Open)
        {
            page = "main";
            Aim();
        }
        if (grip.Open)
        {
            Point();
            chosen = Dial.Sector(pointer.x, pointer.y, Entries().Count);
        }
        if (act == Grip.Act.Choose)
        {
            var entries = Entries();
            if (chosen >= 0 && chosen < entries.Count && entries[chosen].Usable)
            {
                entries[chosen].Do();
                if (entries[chosen].Stays) grip.Stay();
                Aim();
            }
        }
        IsOpen = grip.Open;
    }

    private void Aim()
    {
        pointer = Vector2.zero;
        chosen = -1;
    }

    private void Point()
    {
        var mouse = ReInput.controllers.Mouse;
        if (mouse != null) pointer = Vector2.ClampMagnitude(pointer + new Vector2(mouse.GetAxis(0), mouse.GetAxis(1)) * 0.08f, 1.2f);
        var player = GameManager.playerInput;
        if (player == null) return;
        // The stick the game's own radial menu uses.
        var stick = new Vector2(player.GetAxis("Radial Menu Horizontal"), -player.GetAxis("Radial Menu Vertical"));
        if (stick.sqrMagnitude > 0.4f) pointer = stick.normalized;
    }

    private bool Held()
    {
        if (key.Value != KeyCode.None && Input.GetKey(key.Value)) return true;
        if (!ReInput.isReady) return false;
        var bound = control.Value.Split('|');
        if (bound.Length < 4 || !int.TryParse(bound[0], out var type) || !int.TryParse(bound[2], out var element) || !int.TryParse(bound[3], out var pole)) return false;
        // The very device if it is there, else any of its kind with that element: ids of devices change between starts.
        var found = ReInput.controllers.Controllers.Where(c => (int)c.type == type).ToList();
        var same = found.Where(c => c.deviceInstanceGuid.ToString() == bound[1]).ToList();
        foreach (var device in same.Count > 0 ? same : found)
            if (pole == 0 ? device.GetButtonById(element) : device is ControllerWithAxes axes && axes.GetAxisById(element) * pole > 0.5f) return true;
        return false;
    }

    private void Capture()
    {
        if (controls == null || Input.GetKeyDown(KeyCode.Escape)) { capturing = false; return; }
        var found = ReInput.controllers.polling.PollAllControllersForFirstElementDown();
        // Not the left mouse button, whose click started this, and moving the mouse is not a button.
        if (!found.success || (found.controllerType == ControllerType.Mouse && (found.elementType == ControllerElementType.Axis || found.elementIndex == 0))) return;
        var pole = found.elementType == ControllerElementType.Axis ? (found.axisPole == Pole.Positive ? 1 : -1) : 0;
        control.Value = $"{(int)found.controllerType}|{found.controller.deviceInstanceGuid}|{found.elementIdentifierId}|{pole}|{found.elementIdentifierName}";
        capturing = false;
    }

    private void Command(string set, JToken value, JArray kinds = null)
    {
        var command = new JObject { ["page"] = state["page"], ["set"] = set, ["value"] = value };
        if (kinds != null) command["kind"] = kinds;
        send(command.ToString(Newtonsoft.Json.Formatting.None));
    }

    private bool On(string name) => (bool?)state[name] ?? false;
    private bool Calls(string kind) => !(state["off"] is JArray off && off.Any(o => (string)o == kind));
    private static string Word(bool on) => on ? "ON" : "OFF";

    private Entry Ask(string name, string icon, string what) => new Entry { Label = name, Icon = icon, Do = () => send("\"" + what + "\"") };
    private Entry Ring(string name, string icon, string to) => new Entry { Label = name, Icon = icon, Do = () => page = to, Stays = true };
    private Entry Toggle(string name, string icon, string set) => new Entry { Label = $"{name}: {Word(On(set))}", Icon = icon, Usable = Connected, Do = () => Command(set, !On(set)) };
    private Entry Call(string name, string icon, params string[] kinds) => new Entry
    {
        Label = $"{name}: {Word(Calls(kinds[0]))}",
        Icon = icon,
        Usable = Connected,
        Do = () =>
        {
            // One command for them all: two in a row could overtake each other on the page.
            Command("call", !Calls(kinds[0]), new JArray(kinds));
        },
    };
    private Entry Volume(string name, string icon, int by) => new Entry { Label = $"{name} ({(int?)state["volume"] ?? 0})", Icon = icon, Usable = Connected, Stays = true, Do = () => Command("volume", Mathf.Clamp(((int?)state["volume"] ?? 80) + by, 0, 100)) };
    private Entry Zoom(string name, string icon, int by)
    {
        var at = Array.IndexOf(Ranges, (int?)state["range"] ?? 20);
        var to = Ranges[Mathf.Clamp(at + by, 0, Ranges.Length - 1)];
        return new Entry { Label = $"{name} ({(int?)state["range"] ?? 0} nm)", Icon = icon, Usable = Connected, Stays = true, Do = () => Command("range", to) };
    }

    private List<Entry> Entries()
    {
        var back = Ring("Back", "back", "main");
        var female = (string)state["voice"] == "mary" || (string)state["voice"] == "eve";
        switch (page)
        {
            case "voice":
                return new List<Entry>
                {
                    Toggle("Voice", "power", "voiceOn"),
                    new Entry { Label = female ? "Voice: female" : "Voice: male", Icon = "gender", Usable = Connected, Do = () => Command("voice", female ? "michael" : "mary") },
                    Volume("Louder", "volup", 10),
                    Volume("Quieter", "voldown", -10),
                    Toggle("Urgent delivery", "urgent", "urgency"),
                    Toggle("Vary small talk", "chat", "varied"),
                    back,
                };
            case "calls":
                return new List<Entry>
                {
                    Call("Picture", "picture", "picture"),
                    Call("Threat, merged", "threat", "threat", "merged"),
                    Toggle("Tripwire", "tripwire", "tripwire"),
                    Call("SAM", "sam", "sam"),
                    Call("Check-in", "checkin", "checkin"),
                    Call("Tower", "tower", "tower"),
                    Toggle("Ground picture", "ground", "ground"),
                    back,
                };
            case "scope":
                return new List<Entry>
                {
                    Zoom("Zoom in", "zoomin", -1),
                    Zoom("Zoom out", "zoomout", 1),
                    new Entry { Label = "Centre on me", Icon = "centre", Usable = Connected, Do = () => Command("follow", true) },
                    Toggle("Bullseye", "bullseye", "bulls"),
                    new Entry { Label = $"Picture text: {Word(panel.Value)}", Icon = "panel", Do = () => panel.Value = !panel.Value },
                    back,
                };
            default:
                return new List<Entry>
                {
                    Ask("Bogey dope", "bogey", "bogey"),
                    Ask("Declare", "declare", "declare"),
                    Ask("Picture", "picture", "picture"),
                    Ring("Voice", "voice", "voice"),
                    Ring("Calls", "calls", "calls"),
                    Ring("Scope", "scope", "scope"),
                };
        }
    }

    public void Draw()
    {
        if (icons == null) Make();
        // Drawn as on a screen 1080 high, whatever its size.
        var scale = Screen.height / 1080f;
        GUI.matrix = Matrix4x4.Scale(new Vector3(scale, scale, 1));
        var width = Screen.width / scale;

        if (controls != null)
        {
            var bound = control.Value.Split('|');
            var name = bound.Length > 4 ? bound[4] : "not set";
            if (GUI.Button(new Rect(20, 1080 - 70, 420, 50), capturing ? "Press a key or button (Esc cancels)" : $"AWACS menu: {name}  -  click to set")) capturing = true;
            return;
        }
        if (Away) return;

        var picture = (string)state["picture"];
        if (panel.Value && Connected && !string.IsNullOrEmpty(picture))
        {
            var content = new GUIContent(picture);
            var height = words.CalcHeight(content, 420);
            GUI.Box(new Rect(width - 450, 90, 440, height + 20), GUIContent.none);
            GUI.Label(new Rect(width - 440, 100, 420, height), content, words);
        }

        if (!IsOpen) return;
        var centre = new Vector2(width / 2, 540);
        Circle(centre, 330, new Color(0.02f, 0.05f, 0.08f, 0.75f));
        var entries = Entries();
        for (var i = 0; i < entries.Count; i++)
        {
            var turn = 2 * Mathf.PI * i / entries.Count;
            var at = centre + new Vector2(Mathf.Sin(turn), -Mathf.Cos(turn)) * 225;
            if (i == chosen) Circle(at, 74, new Color(0.2f, 0.75f, 0.45f, 0.55f));
            GUI.color = entries[i].Usable ? Color.white : new Color(1, 1, 1, 0.35f);
            var icon = Math.Max(0, Array.IndexOf(Icons, entries[i].Icon));
            GUI.DrawTextureWithTexCoords(new Rect(at.x - 28, at.y - 46, 56, 56), this.icons, new Rect((float)icon / Icons.Length, 0, 1f / Icons.Length, 1));
            GUI.Label(new Rect(at.x - 85, at.y + 12, 170, 44), entries[i].Label, label);
            GUI.color = Color.white;
        }
        var said = chosen >= 0 && chosen < entries.Count ? entries[chosen].Label : "AWACS";
        if (!Connected) said += "\nScope not connected";
        else if (!string.IsNullOrEmpty((string)state["problem"])) said += "\n" + (string)state["problem"];
        GUI.Label(new Rect(centre.x - 120, centre.y - 60, 240, 120), said, label);
    }

    private void Circle(Vector2 centre, float radius, Color colour) =>
        GUI.DrawTexture(new Rect(centre.x - radius, centre.y - radius, 2 * radius, 2 * radius), disc, ScaleMode.StretchToFill, true, 0, colour, 0, 0);

    private void Make()
    {
        icons = new Texture2D(2, 2);
        using (var stream = typeof(Wheel).Assembly.GetManifestResourceStream("icons.png"))
        {
            var bytes = new byte[stream.Length];
            for (var read = 0; read < bytes.Length;) read += stream.Read(bytes, read, bytes.Length - read);
            icons.LoadImage(bytes);
        }
        const int size = 256;
        disc = new Texture2D(size, size, TextureFormat.RGBA32, false);
        for (var y = 0; y < size; y++)
            for (var x = 0; x < size; x++)
                disc.SetPixel(x, y, new Color(1, 1, 1, Mathf.Clamp01(size / 2f - Vector2.Distance(new Vector2(x, y), new Vector2(size / 2f, size / 2f)))));
        disc.Apply();
        label = new GUIStyle(GUI.skin.label) { alignment = TextAnchor.UpperCenter, fontSize = 16, wordWrap = true, richText = false };
        label.normal.textColor = Color.white;
        words = new GUIStyle(label) { alignment = TextAnchor.UpperLeft, fontSize = 18 };
    }
}
