using System;
using HarmonyLib;
using Rewired;

namespace NuclearOptionAwacs;

/// <summary>
/// An input action of our own, so that the wheel is one line in the game's bindings screen. The game binds, saves and
/// reads it like its own. Without the mod the game drops the saved entry and nothing else.
/// </summary>
internal static class Binding
{
    // Far above the game's own ids, which end below 100. Never change it: saved bindings name the action by it.
    private const int Id = 9000;
    private static bool added;
    private static Action<string> problem = _ => { };

    public static bool Held => added && GameManager.playerInput != null && GameManager.playerInput.GetButton(Id);

    /// <summary>Before Rewired starts: afterwards it takes no new actions.</summary>
    public static void Patch(Harmony harmony, Action<string> log)
    {
        problem = log;
        if (ReInput.isReady) log("the game's input was ready before the mod: no AWACS menu line in the bindings");
        else harmony.Patch(AccessTools.Method(typeof(InputManager_Base), "Awake"), prefix: new HarmonyMethod(typeof(Binding), nameof(Add)));
    }

    // Whatever goes wrong stays in here: an exception would keep the game's input from starting at all.
    private static void Add(InputManager_Base __instance)
    {
        try
        {
            var data = __instance.userData;
            var like = data.GetAction("Radial Menu");
            if (like == null || data.GetActionById(Id) != null)
            {
                problem("the game's actions are not as expected: no AWACS menu line in the bindings");
                return;
            }
            var counter = Traverse.Create(data).Field("actionIdCounter");
            var next = counter.GetValue<int>();
            counter.SetValue(Id);
            try { data.InsertAction(like.categoryId, like.id); }
            finally { counter.SetValue(next); }
            var action = Traverse.Create(data.GetActionById(Id));
            action.Field("_name").SetValue("AWACS menu");
            action.Field("_descriptiveName").SetValue("AWACS menu");
            added = true;
        }
        catch (Exception e) { problem("no AWACS menu line in the bindings: " + e); }
    }
}
