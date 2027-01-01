using System.IO;
using UnityEngine;

namespace NuclearOptionAwacs;

/// <summary>The AWACS row of the main menu's mods window. A game under Proton cannot start programs of the computer, so
/// a click only leaves a request for the start script that Steam runs beside the game.</summary>
internal sealed class MenuButton
{
    private const string Idle = "START SCOPE";
    private static readonly BepInEx.Logging.ManualLogSource Log = BepInEx.Logging.Logger.CreateLogSource("AWACS");
    private readonly string request = Path.Combine(BepInEx.Paths.ConfigPath, "NuclearOptionAwacs.start");
    public string Label { get; private set; } = Idle;
    public bool Usable { get; private set; } = true;
    private float next;
    private float? clicked;
    // The last click found no start script.
    private bool missing;
    // The start script took a click in this game, so the voice runs. Kept when the menu is rebuilt.
    private bool started;
    private readonly System.Func<bool> connected;

    /// <param name="connected">A scope tab is open.</param>
    public MenuButton(System.Func<bool> connected) => this.connected = connected;

    public void Update()
    {
        // Twice a second is enough to look for the file and the tab.
        if (Time.unscaledTime < next) return;
        next = Time.unscaledTime + 0.5f;
        var there = connected();
        if (clicked != null)
        {
            var waited = Time.unscaledTime - clicked.Value;
            if (File.Exists(request))
            {
                // The script takes it within a second.
                if (waited < 5f) return;
                File.Delete(request);
                missing = true;
            }
            // Taken: a moment for the page to connect, so that a second click opens no second tab.
            else if (!there && waited <= 8f) return;
            else started = true;
            clicked = null;
        }
        if (there) missing = false;
        Show(missing ? "NO START SCRIPT" : there ? "CONNECTED" : Idle,
            // A tab left open from before connects by itself, without the voice: it takes one press to start that.
            !(there && started));
    }

    public void Click()
    {
        // A whole line, or the script waits; "raise" where a scope is there already, so that no second one opens.
        var there = connected();
        File.WriteAllText(request, there ? "raise\n" : "tab\n");
        Log.LogInfo(there ? "button: a scope is connected" : "button: opening a scope");
        clicked = Time.unscaledTime;
        Show("STARTING", false);
    }

    private void Show(string text, bool enabled)
    {
        Label = text;
        Usable = enabled;
    }
}
