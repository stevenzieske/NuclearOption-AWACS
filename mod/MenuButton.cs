using System.IO;

namespace NuclearOptionAwacs;

/// <summary>The AWACS row of the main menu's mods window. A game under Proton cannot start programs of the computer, so
/// a click only leaves a request for the start script that Steam runs beside the game. So does, once, a scope tab left
/// open from the last game: it connects by itself, and its voice service ended with that game.</summary>
internal sealed class MenuButton
{
    private const string Idle = "START SCOPE";
    private static readonly BepInEx.Logging.ManualLogSource Log = BepInEx.Logging.Logger.CreateLogSource("AWACS");
    private readonly string request;
    public string Label { get; private set; } = Idle;
    public bool Usable { get; private set; } = true;
    private float next, now;
    private float? clicked;
    // The last click found no start script.
    private bool missing;
    // The start script took a click in this game, so the voice runs. Kept when the menu is rebuilt.
    private bool started;
    // The voice was asked for without a click in this game: not again and again where no script answers.
    private bool asked;
    private readonly System.Func<bool> connected;

    /// <param name="request">The file the start script looks for.</param>
    /// <param name="connected">A scope tab is open.</param>
    public MenuButton(string request, System.Func<bool> connected) => (this.request, this.connected) = (request, connected);

    /// <param name="time">Seconds, running on while the game is paused.</param>
    public void Update(float time)
    {
        now = time;
        // Twice a second is enough to look for the file and the tab.
        if (now < next) return;
        next = now + 0.5f;
        var there = connected();
        if (clicked != null)
        {
            var waited = now - clicked.Value;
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
        if (there && !started && !asked)
        {
            asked = true;
            Log.LogInfo("a scope tab is open already: starting its voice");
            Ask("voice");
            return;
        }
        if (there) missing = false;
        Show(missing ? "NO START SCRIPT" : there ? "CONNECTED" : Idle,
            // Still to be pressed where the start script did not answer.
            !(there && started));
    }

    public void Click()
    {
        // "raise" where a scope is there already, so that no second one opens.
        var there = connected();
        Log.LogInfo(there ? "button: a scope is connected" : "button: opening a scope");
        Ask(there ? "raise" : "tab");
    }

    private void Ask(string what)
    {
        // A whole line, or the script waits.
        File.WriteAllText(request, what + "\n");
        clicked = now;
        Show("STARTING", false);
    }

    private void Show(string text, bool enabled)
    {
        Label = text;
        Usable = enabled;
    }
}
