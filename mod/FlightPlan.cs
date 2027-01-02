using System.Reflection;
using BepInEx.Bootstrap;
using Newtonsoft.Json.Linq;

namespace NuclearOptionAwacs;

/// <summary>The air drop of the Flight Plan Manager mod, where installed. Found at run time: neither mod needs the other.</summary>
internal static class FlightPlan
{
    private static PropertyInfo cue;
    private static bool looked;

    public static JToken Drop()
    {
        if (!looked)
        {
            // Asked on the first snapshot of a mission: every mod has loaded by then.
            looked = true;
            var link = Chainloader.PluginInfos.TryGetValue("de.stevenzieske.nuclearoption.flightplan", out var info) && info.Instance != null
                ? info.Instance.GetType().Assembly.GetType("NuclearOptionFlightPlan.Link") : null;
            cue = link?.GetProperty("Cue");
        }
        return cue?.GetValue(null) is string json ? JToken.Parse(json) : JValue.CreateNull();
    }
}
