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
    internal sealed class Entry
    {
        /// <summary>Note: what stands under the icon, as the game writes a weapon's count.</summary>
        public string Label, Icon, Note;
        public Action Do;
        public bool Usable = true;
        /// <summary>The wheel stays open after it: another ring, or a step one may want to repeat.</summary>
        public bool Stays;
    }

    private static readonly int[] Ranges = { 5, 10, 20, 40, 80 };
    /// <summary>Seconds without a report after which the scope counts as gone.</summary>
    private const float Fresh = 12;

    public static bool IsOpen { get; private set; }

    private readonly Action<string> send;
    private readonly ConfigEntry<bool> panel;
    private readonly Grip grip = new Grip();
    private JObject state = new JObject();
    private float heard = float.NegativeInfinity;
    private string page = "main";
    private Vector2 pointer;
    private int chosen = -1;
    private readonly Face face = new Face();
    private GUIStyle words;

    public Wheel(ConfigFile config, Action<string> send)
    {
        this.send = send;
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
        if (!flying || Away || NuclearOption.MissionEditorScripts.InputFieldChecker.InsideInputField || (!grip.Open && RadialMenuMain.IsInUse()))
        {
            grip.Close(Binding.Held);
            IsOpen = false;
            face.Hide();
            return;
        }
        var act = grip.Update(Binding.Held, Time.unscaledTime);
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
        if (!IsOpen)
        {
            face.Hide();
            return;
        }
        var shown = Entries();
        var centre = chosen >= 0 && chosen < shown.Count ? shown[chosen].Label : "AWACS";
        if (!Connected) centre += "\nScope not connected";
        else if (!string.IsNullOrEmpty((string)state["problem"])) centre += "\n" + (string)state["problem"];
        if (!face.Show(shown, chosen, centre))
        {
            grip.Close(Binding.Held);
            IsOpen = false;
        }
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
    private Entry Toggle(string name, string icon, string set) => new Entry { Label = $"{name}: {Word(On(set))}", Note = Word(On(set)), Icon = icon, Usable = Connected, Do = () => Command(set, !On(set)) };
    private Entry Call(string name, string icon, params string[] kinds) => new Entry
    {
        Label = $"{name}: {Word(Calls(kinds[0]))}",
        Note = Word(Calls(kinds[0])),
        Icon = icon,
        Usable = Connected,
        Do = () =>
        {
            // One command for them all: two in a row could overtake each other on the page.
            Command("call", !Calls(kinds[0]), new JArray(kinds));
        },
    };
    private Entry Volume(string name, string icon, int by) => new Entry { Label = $"{name} ({(int?)state["volume"] ?? 0})", Note = $"{(int?)state["volume"] ?? 0}", Icon = icon, Usable = Connected, Stays = true, Do = () => Command("volume", Mathf.Clamp(((int?)state["volume"] ?? 80) + by, 0, 100)) };
    private Entry Zoom(string name, string icon, int by)
    {
        var at = Array.IndexOf(Ranges, (int?)state["range"] ?? 20);
        var to = Ranges[Mathf.Clamp(at + by, 0, Ranges.Length - 1)];
        return new Entry { Label = $"{name} ({(int?)state["range"] ?? 0} nm)", Note = $"{(int?)state["range"] ?? 0}", Icon = icon, Usable = Connected, Stays = true, Do = () => Command("range", to) };
    }

    private List<Entry> Entries()
    {
        // At the top of every ring, so it is always in the same place.
        var back = Ring("Back", "back", "main");
        back.Note = "BACK";
        var female = (string)state["voice"] == "mary" || (string)state["voice"] == "eve";
        switch (page)
        {
            case "voice":
                return new List<Entry>
                {
                    back,
                    Toggle("Voice", "power", "voiceOn"),
                    new Entry { Label = female ? "Voice: female" : "Voice: male", Note = female ? "F" : "M", Icon = "gender", Usable = Connected, Do = () => Command("voice", female ? "michael" : "mary") },
                    Volume("Louder", "volup", 10),
                    Volume("Quieter", "voldown", -10),
                    Toggle("Urgent delivery", "urgent", "urgency"),
                    Toggle("Vary small talk", "chat", "varied"),
                };
            case "calls":
                return new List<Entry>
                {
                    back,
                    Call("Picture", "picture", "picture"),
                    Call("Threat, merged", "threat", "threat", "merged"),
                    Toggle("Tripwire", "tripwire", "tripwire"),
                    Call("SAM", "sam", "sam"),
                    Call("Check-in", "checkin", "checkin"),
                    Call("Tower", "tower", "tower"),
                    Toggle("Ground picture", "ground", "ground"),
                };
            case "scope":
                return new List<Entry>
                {
                    back,
                    Zoom("Zoom in", "zoomin", -1),
                    Zoom("Zoom out", "zoomout", 1),
                    new Entry { Label = "Centre on me", Icon = "centre", Usable = Connected, Do = () => Command("follow", true) },
                    Toggle("Bullseye", "bullseye", "bulls"),
                    new Entry { Label = $"Picture text: {Word(panel.Value)}", Note = Word(panel.Value), Icon = "panel", Do = () => panel.Value = !panel.Value },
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

    /// <summary>The last picture call, top right.</summary>
    public void Draw()
    {
        if (Away) return;
        if (words == null)
        {
            words = new GUIStyle(GUI.skin.label) { alignment = TextAnchor.UpperLeft, fontSize = 18, wordWrap = true, richText = false };
            words.normal.textColor = Color.white;
        }
        // Drawn as on a screen 1080 high, whatever its size.
        var scale = Screen.height / 1080f;
        GUI.matrix = Matrix4x4.Scale(new Vector3(scale, scale, 1));
        var width = Screen.width / scale;

        var picture = (string)state["picture"];
        if (panel.Value && Connected && !string.IsNullOrEmpty(picture))
        {
            var content = new GUIContent(picture);
            var height = words.CalcHeight(content, 420);
            GUI.Box(new Rect(width - 450, 90, 440, height + 20), GUIContent.none);
            GUI.Label(new Rect(width - 440, 100, 420, height), content, words);
        }
    }
}
