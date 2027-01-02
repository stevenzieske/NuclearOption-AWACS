using System.Reflection;
using BepInEx;
using BepInEx.Bootstrap;
using Newtonsoft.Json.Linq;

namespace NuclearOptionAwacs;

/// <summary>The air drop of the Flight Plan Manager mod, where installed. Found at run time: neither mod needs the other.</summary>
internal static class FlightPlan
{
    private static PropertyInfo cue;
    /// <summary>Asked in a mission only: every mod has loaded by then.</summary>
    public static bool Installed => Mod != null;
    private static BaseUnityPlugin Mod => Chainloader.PluginInfos.TryGetValue("de.stevenzieske.nuclearoption.flightplan", out var info) ? info.Instance : null;
    private static bool looked;

    public static JToken Drop()
    {
        if (!looked)
        {
            looked = true;
            var mod = Mod;
            var link = mod == null ? null : mod.GetType().Assembly.GetType("NuclearOptionFlightPlan.Link");
            cue = link?.GetProperty("Cue");
        }
        return cue?.GetValue(null) is string json ? JToken.Parse(json) : JValue.CreateNull();
    }
}
