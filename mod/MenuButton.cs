using System.IO;
using System.Linq;
using HarmonyLib;
using TMPro;
using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.UI;

namespace NuclearOptionAwacs;

/// <summary>The AWACS button in the main menu. A game under Proton cannot start programs of the computer, so a click only
/// leaves a request for the start script that Steam runs beside the game.</summary>
internal sealed class MenuButton
{
    private const string Label = "AWACS";
    private static readonly BepInEx.Logging.ManualLogSource Log = BepInEx.Logging.Logger.CreateLogSource("AWACS");
    private readonly string request = Path.Combine(BepInEx.Paths.ConfigPath, "NuclearOptionAwacs.start");
    private Button button;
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
        if (button == null)
        {
            clicked = null;
            missing = false;
            Attach();
            return;
        }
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
        Show(Label + (missing ? ": NO START SCRIPT" : there ? ": CONNECTED" : ""),
            // A tab left open from before connects by itself, without the voice: it takes one press to start that.
            !(there && started));
    }

    private void Click()
    {
        // A whole line, or the script waits; "raise" where a scope is there already, so that no second one opens.
        var there = connected();
        File.WriteAllText(request, there ? "raise\n" : "tab\n");
        Log.LogInfo(there ? "button: a scope is connected" : "button: opening a scope");
        clicked = Time.unscaledTime;
        Show(Label + ": STARTING", false);
        // A clicked button stays selected and keeps that shade, which looks like switched off.
        EventSystem.current?.SetSelectedGameObject(null);
    }

    private void Show(string text, bool enabled)
    {
        button.GetComponentInChildren<TMP_Text>(true).text = text;
        button.interactable = enabled;
    }

    private void Attach()
    {
        if (Time.unscaledTime < next) return;
        next = Time.unscaledTime + 0.5f;
        if (MainMenu.State != MainMenu.LoadingState.Loaded) return;
        var menu = Object.FindAnyObjectByType<MainMenu>();
        if (menu == null) return;
        var workshop = menu.GetComponentsInChildren<Button>(true).FirstOrDefault(b => b.name == "WorkshopButton");
        if (workshop == null) return;
        var source = (Button)AccessTools.Field(typeof(MainMenu), "missionsButton").GetValue(menu);
        if (source == null) return;

        // Copied under an inactive parent, so that none of the game's scripts wakes up before they are gone.
        var holder = new GameObject("AwacsTemplate");
        holder.SetActive(false);
        var copy = Object.Instantiate(source.gameObject, holder.transform);
        foreach (var script in copy.GetComponentsInChildren<MonoBehaviour>(true))
        {
            var space = script.GetType().Namespace ?? "";
            if (script is EventTrigger || !(space.StartsWith("UnityEngine") || space.StartsWith("TMPro") || script.GetType().Name.Contains("Style")))
                Object.DestroyImmediate(script);
        }
        // Beside the button column's layout, not inside it, so no button of the game moves.
        copy.transform.SetParent(workshop.transform.parent.parent, false);
        Object.Destroy(holder);
        copy.name = "AwacsButton";
        copy.SetActive(true);
        if (!copy.TryGetComponent<LayoutElement>(out var layout)) layout = copy.AddComponent<LayoutElement>();
        layout.ignoreLayout = true;

        button = copy.GetComponent<Button>();
        // Wiring set in the game's editor survives RemoveAllListeners, so the event is replaced.
        button.onClick = new Button.ButtonClickedEvent();
        button.onClick.AddListener(Click);
        var label = button.GetComponentInChildren<TMP_Text>(true);
        label.enableAutoSizing = true;
        label.fontSizeMin = 9f;
        label.fontSizeMax = workshop.GetComponentInChildren<TMP_Text>(true).fontSize;
        label.alignment = TextAlignmentOptions.Center;
        Show(Label, true);

        var rect = (RectTransform)copy.transform;
        var like = (RectTransform)workshop.transform;
        rect.anchorMin = rect.anchorMax = rect.pivot = new Vector2(0.5f, 0.5f);
        rect.sizeDelta = like.rect.size;
        // Below Workshop, where the Loadout Presets mod puts its button too: then below that one.
        var places = BepInEx.Bootstrap.Chainloader.PluginInfos.ContainsKey("de.stevenzieske.nuclearoption.loadoutpresets") ? 2 : 1;
        rect.position = like.TransformPoint(like.rect.center) - new Vector3(0f, places * (like.rect.height + 15f) * like.lossyScale.y, 0f);
    }
}
