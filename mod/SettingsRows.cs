using System;
using System.Collections.Generic;
using System.Linq;
using BepInEx.Configuration;

namespace NuclearOptionAwacs;

/// <summary>What the gear in the mods window shows: the controller's settings in tabs.</summary>
internal static class SettingsRows
{
    private const string Voice = "VOICE", Calls = "CALLS", Limits = "LIMITS", Cockpit = "COCKPIT TEXT";

    public static object[][] Make(Settings settings, Wheel wheel)
    {
        static string Help<T>(ConfigEntry<T> entry) => entry.Description.Description;
        static object[] Switch(string tab, string name, ConfigEntry<bool> entry) => ModsHub.Toggle(tab, name.ToUpperInvariant(), Help(entry), entry);
        static object[] Number(string name, ConfigEntry<int> entry, string unit, Action<int> step, Func<bool> usable, string tab = Limits) =>
            ModsHub.Step(tab, name.ToUpperInvariant(), Help(entry), () => entry.Value + unit, step, usable);
        static object[] Miles(string name, ConfigEntry<int> entry, Func<bool> usable) => Number(name, entry, " nm", by => Settings.StepMiles(entry, by), usable);
        object[] Minutes(string name, ConfigEntry<float> entry) =>
            ModsHub.Step(Limits, name, Help(entry), () => entry.Value.ToString("0.#") + " min", by => Settings.StepMinutes(entry, by), () => settings.Call["picture"].Value);
        object[] Callsign(string name, ConfigEntry<string> entry) => ModsHub.Text(Voice, name, Help(entry), () => entry.Value, typed => settings.Type(entry, typed));

        var rows = new List<object[]>
        {
            ModsHub.Choice(Voice, "VOICE", Help(settings.Voice), () => Settings.Voices.First(v => v.Id == settings.Voice.Value).Label, () =>
            {
                var at = Array.FindIndex(Settings.Voices, v => v.Id == settings.Voice.Value);
                settings.Voice.Value = Settings.Voices[(at + 1) % Settings.Voices.Length].Id;
            }),
            ModsHub.Press(Voice, "TRY THE VOICE", () => !wheel.Connected ? "Needs the scope page: press START SCOPE in the list of mods."
                : wheel.Problem.Length > 0 ? wheel.Problem : "Plays a radio check in this voice, through the scope page.",
                () => wheel.Connected ? "PLAY" : "NO SCOPE", _ => wheel.Try(), () => wheel.Connected),
            Callsign("YOUR CALLSIGN", settings.You),
            Callsign("AWACS CALLSIGN", settings.Us),
            Switch(Voice, "Vary the small talk", settings.Varied),
            Switch(Voice, "Urgent delivery", settings.Urgency),
            Switch(Voice, "Metric units in calls", settings.Metric),
        };
        rows.AddRange(Settings.Sounds.Select(s => Number(s.Label, settings.Level[s.Key], "", by => Settings.Step(settings.Level[s.Key], by, 5), null, Voice)));

        rows.AddRange(Settings.Calls.Select(c => Switch(Calls, c.Label, settings.Call[c.Kind])));
        rows.Add(Switch(Calls, "Ground picture", settings.Ground));
        rows.Add(Switch(Calls, "Tripwire", settings.Tripwire));

        rows.Add(Minutes("PICTURE EVERY", settings.Every));
        rows.Add(Minutes("GIVE OR TAKE", settings.Spread));
        rows.Add(Number("Bingo fuel", settings.Bingo, " %", by => Settings.Step(settings.Bingo, by, 5), () => settings.Call["bingo"].Value));
        rows.Add(Miles("Threat distance", settings.Threat, () => settings.Call["threat"].Value));
        rows.Add(Miles("Merged distance", settings.Merged, () => settings.Call["merged"].Value));
        rows.Add(Miles("Tripwire distance", settings.TripwireMiles, () => settings.Tripwire.Value));

        rows.Add(Switch(Cockpit, "Cockpit text box", settings.PictureText));
        rows.AddRange(Settings.Texts.Select(t => Switch(Cockpit, t.Label, settings.Text[t.Kind])));
        return rows.ToArray();
    }
}
