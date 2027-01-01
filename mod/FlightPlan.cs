using System.Reflection;
using BepInEx.Bootstrap;
using Newtonsoft.Json.Linq;

namespace NuclearOptionAwacs;

/// <summary>The air drop of the Flight Plan Manager mod, where installed. Found at run time: neither mod needs the other.</summary>
internal static class FlightPlan
{
    private static PropertyInfo cue;
    private static MethodInfo alive;
    private static bool looked;

    /// <param name="calling">The page calls drops, so the other mod may keep its drop queue off the HUD.</param>
    public static JToken Drop(bool calling)
    {
        if (!looked)
        {
            // Asked on the first snapshot of a mission: every mod has loaded by then.
            looked = true;
            var link = Chainloader.PluginInfos.TryGetValue("de.stevenzieske.nuclearoption.flightplan", out var info) && info.Instance != null
                ? info.Instance.GetType().Assembly.GetType("NuclearOptionFlightPlan.Link") : null;
            cue = link?.GetProperty("Cue");
            alive = link?.GetMethod("VoiceAlive");
        }
        if (calling) alive?.Invoke(null, null);
        return cue?.GetValue(null) is string json ? JToken.Parse(json) : JValue.CreateNull();
    }
}
