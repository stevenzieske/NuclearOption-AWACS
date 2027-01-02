using System;
using System.Collections.Generic;
using System.Linq;
using BepInEx.Configuration;
using Newtonsoft.Json.Linq;

namespace NuclearOptionAwacs;

/// <summary>
/// The controller's settings, kept in the mod's config and sent to the scope page as the "settings" event. Nothing of the
/// game here, so test/mod-server can run it.
/// </summary>
public sealed class Settings
{
    public static readonly (string Id, string Label)[] Voices =
    {
        ("mary", "FEMALE: MARY"), ("eve", "FEMALE: EVE"), ("michael", "MALE: MICHAEL"), ("george", "MALE: GEORGE"),
    };

    public static readonly (string Kind, string Label, string Help)[] Calls =
    {
        ("missile", "Missile", "Warns you of a missile coming at you, with how it guides and where it comes from."),
        ("threat", "Threat", "Warns you when a hostile group comes inside the threat distance and you are not yet engaging it."),
        ("merged", "Merged", "Tells you that a hostile group is inside the merged distance: the fight is close in."),
        ("new", "New and pop-up group", "Reports a hostile group when it appears. Within 20 nm it is a pop-up group."),
        ("faded", "Faded", "Says where a hostile group was when contact with it is lost."),
        ("picture", "Picture", "The overview of the hostile air groups, after your check-in and then regularly."),
        ("weapon", "Weapon release", "The controller repeats what you fire, such as fox three or rifle."),
        ("splash", "Splash", "Confirms that the target of your weapon went down."),
        ("sam", "SAM", "Warns you when you come within reach of an air defence shown on your map."),
        ("checkin", "Check-in", "The radio check when you spawn and the check-in once airborne. With it on, the controller tells you nothing before you checked in."),
        ("tower", "Tower and handoffs", "Taxi, takeoff and landing calls at your airbases, and the handoffs to and from the controller."),
        ("bingo", "Bingo", "You report that your fuel is down to the bingo level, and the controller answers."),
        ("winchester", "Winchester", "You report that your last missile, bomb or rocket is gone."),
        ("mayday", "Mayday", "Your mayday when you eject in the air, and the answer to it."),
        ("mud", "Mud", "You report an enemy ground radar targeting you."),
        ("singer", "Singer", "You report a radar-guided missile launched at you from the surface."),
        ("drop", "Loadmaster", "Calls your air drop from the flight plan mod: one minute, open the ramp, ten seconds, green light."),
        ("mine", "My side of the radio", "Speaks your own lines, such as the check-in and your reports. Without it you only hear the answers."),
        ("sunrise", "Sunrise", "Said when the controller comes on station."),
        ("sunset", "Sunset", "Said when the controller leaves: voice stopped, scope closed or mission over."),
    };

    /// <summary>Every call that can stand as text in the cockpit. Not the loadmaster's: the flight plan mod shows the drop itself.</summary>
    public static readonly (string Kind, string Label, string Help)[] Texts = Calls.Where(c => c.Kind != "drop").Concat(new[]
    {
        ("ground", "Ground picture", "The groups of hostile ground units."),
        ("tripwire", "Tripwire", "The early warning at the tripwire distance."),
        ("bogey", "Bogey dope", "The answer to your bogey dope."),
        ("declare", "Declare", "Whose side a target is on."),
        ("home", "Vector home", "The way to the nearest field you can land at."),
    }).ToArray();

    public static readonly (string Key, string Label, int Start, string Help)[] Sounds =
    {
        ("volume", "Volume", 80, "How loud the radio is, in percent."),
        ("hiss", "Radio static", 30, "The hiss of an open radio channel under each call."),
        ("cabin", "Cabin noise", 35, "The drone of the AWACS cabin behind the controller."),
        ("chatter", "Crew chatter", 25, "Muffled voices of the other controllers in the background."),
        ("click", "Squelch clicks", 50, "The click as the transmit key is pressed and released."),
    };

    private const int MaxCallsign = 30;

    public readonly ConfigEntry<string> Voice, You, Us;
    public readonly ConfigEntry<bool> Varied, Urgency, Metric, Ground, Tripwire, PictureText;
    public readonly ConfigEntry<float> Every, Spread;
    public readonly ConfigEntry<int> Threat, Merged, TripwireMiles, Bingo;
    public readonly Dictionary<string, ConfigEntry<bool>> Call = new Dictionary<string, ConfigEntry<bool>>(), Text = new Dictionary<string, ConfigEntry<bool>>();
    public readonly Dictionary<string, ConfigEntry<int>> Level = new Dictionary<string, ConfigEntry<int>>();
    private readonly ConfigEntry<bool> imported;
    private readonly ConfigFile config;
    private bool quiet;

    /// <summary>A setting changed: send Json() to the page.</summary>
    public event Action Changed;

    public Settings(ConfigFile config)
    {
        this.config = config;
        ConfigEntry<T> Bind<T>(string section, string key, T start, string help, AcceptableValueBase range = null) =>
            config.Bind(section, key, start, new ConfigDescription(help, range));
        ConfigEntry<int> Number(string section, string key, int start, int min, int max, string help) =>
            Bind(section, key, start, help, new AcceptableValueRange<int>(min, max));

        Voice = Bind("Voice", "Voice", "mary", "Who the controller sounds like. You and the tower get other voices.", new AcceptableValueList<string>(Voices.Select(v => v.Id).ToArray()));
        You = Bind("Voice", "YourCallsign", "Viper one one", "How the controller addresses you.");
        Us = Bind("Voice", "AwacsCallsign", "Magic", "What the controller calls itself.");
        Varied = Bind("Voice", "VarySmallTalk", true, "Check-in, tower and reply lines are worded a little differently each time, with greetings by your clock. Tactical calls stay the same.");
        Urgency = Bind("Voice", "UrgentDelivery", true, "Threat, missile and merged calls are spoken faster and with more energy. Off, every call sounds calm.");
        Metric = Bind("Voice", "MetricCalls", false, "Calls in kilometres, metres and km/h, as on a metric HUD. Off, nautical miles, feet and knots. The distances set here stay in nautical miles.");
        foreach (var (key, label, start, help) in Sounds) Level[key] = Number("Sound", label.Replace(" ", ""), start, 0, 100, help);
        foreach (var (kind, _, help) in Calls) Call[kind] = Bind("Calls", kind, true, help);
        Ground = Bind("Calls", "ground", false, "With each picture, also the groups of hostile ground units on your map.");
        Tripwire = Bind("Calls", "tripwire", false, "An early warning when a hostile group crosses the tripwire distance.");
        foreach (var (kind, _, help) in Texts) Text[kind] = Bind("CockpitText", kind, kind == "picture", help);
        Every = Bind("Limits", "PictureEvery", 5f, "How often the picture is repeated, in minutes.", new AcceptableValueRange<float>(1, 60));
        Spread = Bind("Limits", "PictureSpread", 1f, "How much earlier or later the next picture may come, by chance, in minutes.", new AcceptableValueRange<float>(0, 60));
        Threat = Number("Limits", "ThreatMiles", 15, 2, 200, "A hostile group this close to you is called as a threat.");
        Merged = Number("Limits", "MergedMiles", 3, 1, 20, "A hostile group this close to you is called as merged.");
        TripwireMiles = Number("Limits", "TripwireMiles", 40, 2, 200, "A hostile group crossing this distance from you is called once.");
        Bingo = Number("Limits", "BingoPercent", 25, 5, 90, "The fuel left at which you report bingo: time to go home.");
        PictureText = Bind("Menu", "PictureText", true, "The last picture call and the scope's status messages as text, top right.");
        imported = Bind("General", "Imported", false, "The settings once made on the scope page have been taken over. Nothing to change here.");
        config.SettingChanged += (_, _) => { if (!quiet) Changed?.Invoke(); };
    }

    /// <summary>What the page is told. adopt: it has not handed over its own settings yet, and is to do that instead.</summary>
    public string Json()
    {
        var told = new JObject
        {
            ["voice"] = Voice.Value,
            ["you"] = Callsign(You.Value, You),
            ["us"] = Callsign(Us.Value, Us),
            ["varied"] = Varied.Value,
            ["urgency"] = Urgency.Value,
            ["metric"] = Metric.Value,
            ["levels"] = new JObject(Level.Select(l => new JProperty(l.Key, l.Value.Value))),
            ["off"] = new JArray(Call.Where(c => !c.Value.Value).Select(c => c.Key)),
            ["texts"] = new JArray(Text.Where(t => t.Value.Value).Select(t => t.Key)),
            ["ground"] = Ground.Value,
            ["tripwire"] = new JObject { ["on"] = Tripwire.Value, ["miles"] = TripwireMiles.Value },
            ["every"] = new JObject { ["minutes"] = Every.Value, ["spread"] = Spread.Value },
            ["threat"] = Threat.Value,
            ["merge"] = Merged.Value,
            ["bingo"] = Bingo.Value,
        };
        if (!imported.Value) told["adopt"] = true;
        return told.ToString(Newtonsoft.Json.Formatting.None);
    }

    /// <summary>The settings a page kept from before the mod had them: once, and only over what is still at its default.</summary>
    /// <returns>False when this report holds none.</returns>
    public bool Import(string report)
    {
        // A cheap look first: reports come every few seconds.
        if (!report.Contains("\"import\"") || !(JObject.Parse(report)["import"] is JObject from)) return false;
        if (imported.Value) return true;
        var saving = config.SaveOnConfigSet;
        quiet = true;
        config.SaveOnConfigSet = false;
        try
        {
            if (from["voice"]?.Type == JTokenType.String && Voices.Any(v => v.Id == (string)from["voice"])) Fill(Voice, (string)from["voice"]);
            foreach (var (key, entry) in new[] { ("you", You), ("us", Us) })
                if (from[key]?.Type == JTokenType.String) Fill(entry, Callsign((string)from[key], entry));
            Flag(Varied, from["varied"]);
            Flag(Urgency, from["urgency"]);
            Flag(Metric, from["metric"]);
            Flag(Ground, from["ground"]);
            if (from["levels"] is JObject levels) foreach (var level in Level) Whole(level.Value, levels[level.Key]);
            if (Kinds(from["off"]) is HashSet<string> off) foreach (var call in Call) Fill(call.Value, !off.Contains(call.Key));
            if (Kinds(from["texts"]) is HashSet<string> texts) foreach (var text in Text) Fill(text.Value, texts.Contains(text.Key));
            if (from["tripwire"] is JObject tripwire)
            {
                Flag(Tripwire, tripwire["on"]);
                Whole(TripwireMiles, tripwire["miles"]);
            }
            if (from["every"] is JObject every)
            {
                if (Number(every["minutes"]) is double minutes) Fill(Every, (float)Math.Max(1, Math.Min(60, minutes)));
                if (Number(every["spread"]) is double spread) Fill(Spread, (float)Math.Max(0, Math.Min(60, spread)));
            }
            Whole(Threat, from["threat"]);
            Whole(Merged, from["merge"]);
            Whole(Bingo, from["bingo"]);
            imported.Value = true;
        }
        finally
        {
            quiet = false;
            config.SaveOnConfigSet = saving;
        }
        config.Save();
        Changed?.Invoke();
        return true;
    }

    public void Type(ConfigEntry<string> callsign, string typed) => callsign.Value = Callsign(typed, callsign);

    /// <summary>One line of at most 30 characters; nothing left: the default. Also for what was written into the file by hand.</summary>
    private static string Callsign(string typed, ConfigEntry<string> entry)
    {
        var clean = new string(typed.Where(c => !char.IsControl(c)).ToArray()).Trim();
        if (clean.Length > MaxCallsign) clean = clean.Substring(0, MaxCallsign).Trim();
        return clean.Length == 0 ? (string)entry.DefaultValue : clean;
    }

    private static void Fill<T>(ConfigEntry<T> entry, T value)
    {
        if (Equals(entry.Value, entry.DefaultValue)) entry.Value = value;
    }

    private static void Flag(ConfigEntry<bool> entry, JToken value)
    {
        if (value?.Type == JTokenType.Boolean) Fill(entry, (bool)value);
    }

    private static void Whole(ConfigEntry<int> entry, JToken value)
    {
        if (!(Number(value) is double number)) return;
        var range = (AcceptableValueRange<int>)entry.Description.AcceptableValues;
        Fill(entry, (int)Math.Round(Math.Max(range.MinValue, Math.Min(range.MaxValue, number))));
    }

    private static double? Number(JToken value)
    {
        // A whole number too long for a double's range would throw.
        if (value?.Type != JTokenType.Integer && value?.Type != JTokenType.Float) return null;
        return double.TryParse(value.ToString(Newtonsoft.Json.Formatting.None), System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out var number)
            && !double.IsNaN(number) && !double.IsInfinity(number) ? number : (double?)null;
    }

    private static HashSet<string> Kinds(JToken value) =>
        value is JArray list ? new HashSet<string>(list.Where(k => k.Type == JTokenType.String).Select(k => (string)k)) : null;

    /// <summary>The next step up or down; from between two steps to the nearest one that way.</summary>
    public static float Next(float value, int by, float step, float min, float max)
    {
        var at = value / step;
        var next = (by > 0 ? Math.Floor(at + 0.01) + 1 : Math.Ceiling(at - 0.01) - 1) * step;
        return (float)Math.Max(min, Math.Min(max, next));
    }

    /// <summary>Steps a number within its range.</summary>
    public static void Step(ConfigEntry<int> entry, int by, int step)
    {
        var range = (AcceptableValueRange<int>)entry.Description.AcceptableValues;
        entry.Value = (int)Next(entry.Value, by, step, range.MinValue, range.MaxValue);
    }

    /// <summary>Miles: single ones up to 10, fives above.</summary>
    public static void StepMiles(ConfigEntry<int> entry, int by) => Step(entry, by, entry.Value < 10 || entry.Value == 10 && by < 0 ? 1 : 5);

    public static void StepMinutes(ConfigEntry<float> entry, int by)
    {
        var range = (AcceptableValueRange<float>)entry.Description.AcceptableValues;
        entry.Value = Next(entry.Value, by, 0.5f, range.MinValue, range.MaxValue);
    }
}
