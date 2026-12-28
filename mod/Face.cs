using System;
using System.Collections.Generic;
using HarmonyLib;
using TMPro;
using UnityEngine;
using UnityEngine.UI;

namespace NuclearOptionAwacs;

/// <summary>The wheel as it looks: built from the parts of the game's own radial menu, where that one opens.</summary>
internal sealed class Face
{
    // In the order of icons.png, as icons.py draws it.
    private static readonly string[] Names = { "bogey", "declare", "picture", "voice", "calls", "scope", "power", "gender", "volup", "voldown", "urgent", "chat", "threat", "tripwire", "sam", "checkin", "tower", "ground", "zoomin", "zoomout", "centre", "bullseye", "panel", "back", "close", "home", "again" };
    private const float Radius = 90;

    private GameObject root;
    private RadialMenuMain game;
    private Sprite[] icons;
    private TMP_Text words;
    private GameObject sectorPart;
    private Text notePart;
    private Color iconIdle, iconChosen, sectorIdle, sectorChosen;
    private readonly List<(Image sector, Image icon, Text note)> slots = new List<(Image, Image, Text)>();

    public void Hide()
    {
        if (root != null) root.SetActive(false);
    }

    /// <summary>False where the game has no radial menu to take after, so nothing can be shown.</summary>
    public bool Show(IReadOnlyList<Wheel.Entry> entries, int chosen, string centre)
    {
        var menu = SceneSingleton<RadialMenuMain>.i;
        if (menu == null) return false;
        if (root == null || menu != game) Build(menu);
        if (!root.activeSelf)
        {
            // The game's own place and size, which its settings may move.
            var from = (RectTransform)game.transform;
            var to = (RectTransform)root.transform;
            (to.anchorMin, to.anchorMax, to.pivot) = (from.anchorMin, from.anchorMax, from.pivot);
            (to.anchoredPosition, to.sizeDelta, to.localScale) = (from.anchoredPosition, from.sizeDelta, from.localScale);
            root.transform.SetAsLastSibling();
            root.SetActive(true);
        }
        while (slots.Count < entries.Count) slots.Add(Slot());
        var degrees = 360f / Math.Max(1, entries.Count);
        for (var i = 0; i < slots.Count; i++)
        {
            var (sector, icon, note) = slots[i];
            var used = i < entries.Count;
            sector.gameObject.SetActive(used);
            icon.gameObject.SetActive(used);
            if (!used) continue;
            // The ring fills clockwise from the top; turned back by half a sector it sits around its entry.
            sector.fillAmount = 1f / entries.Count;
            sector.transform.localEulerAngles = new Vector3(0, 0, degrees / 2 - i * degrees);
            sector.color = i == chosen ? sectorChosen : sectorIdle;
            var turn = i * degrees * Mathf.Deg2Rad;
            icon.rectTransform.anchoredPosition = new Vector2(Mathf.Sin(turn), Mathf.Cos(turn)) * Radius;
            icon.sprite = icons[Math.Max(0, Array.IndexOf(Names, entries[i].Icon))];
            var colour = i == chosen ? iconChosen : iconIdle;
            if (!entries[i].Usable) colour.a *= 0.35f;
            icon.color = colour;
            note.text = entries[i].Note ?? "";
            note.color = colour;
        }
        words.text = centre;
        return true;
    }

    private static T Of<T>(object from, string field) => (T)AccessTools.Field(from.GetType(), field).GetValue(from);

    private void Build(RadialMenuMain menu)
    {
        if (root != null) UnityEngine.Object.Destroy(root);
        game = menu;
        slots.Clear();
        if (icons == null) icons = Load();
        var action = Of<RadialMenuAction>(menu, "actionWeaponPrefab");
        iconIdle = Of<Color>(action, "defaultColor");
        iconChosen = Of<Color>(action, "selectedColor");
        sectorIdle = Of<Color>(action, "backgroundColorInactive");
        sectorChosen = Of<Color>(action, "backgroundColorActive");
        sectorPart = Of<GameObject>(menu, "sectorObject");
        notePart = Of<GameObject>(menu, "actionPrefab").GetComponentInChildren<Text>(true);

        root = new GameObject("AwacsWheel", typeof(RectTransform));
        root.SetActive(false);
        root.transform.SetParent(menu.transform.parent, false);
        var disc = Of<GameObject>(menu, "menuObject").transform.Find("background");
        Centred(UnityEngine.Object.Instantiate(disc.gameObject, root.transform));
        words = UnityEngine.Object.Instantiate(Of<TMP_Text>(menu, "selectedActionText"), root.transform);
        Centred(words.gameObject);
        words.rectTransform.sizeDelta = new Vector2(120, 100);
        words.alignment = TextAlignmentOptions.Center;
        words.textWrappingMode = TextWrappingModes.Normal;
        // It shows words that came from the page.
        words.richText = false;
    }

    private static void Centred(GameObject part)
    {
        var at = (RectTransform)part.transform;
        (at.anchorMin, at.anchorMax) = (new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f));
        at.anchoredPosition = Vector2.zero;
        part.SetActive(true);
    }

    private (Image, Image, Text) Slot()
    {
        var ring = UnityEngine.Object.Instantiate(sectorPart, root.transform);
        Centred(ring);
        var sector = ring.GetComponent<Image>();
        (sector.type, sector.fillMethod, sector.fillOrigin, sector.fillClockwise) = (Image.Type.Filled, Image.FillMethod.Radial360, (int)Image.Origin360.Top, true);
        // Behind every icon, above the disc.
        ring.transform.SetSiblingIndex(1);

        var icon = new GameObject("icon", typeof(RectTransform)).AddComponent<Image>();
        icon.transform.SetParent(root.transform, false);
        Centred(icon.gameObject);
        icon.rectTransform.sizeDelta = new Vector2(40, 40);

        var note = UnityEngine.Object.Instantiate(notePart, icon.transform);
        Centred(note.gameObject);
        note.rectTransform.anchoredPosition = new Vector2(0, -28);
        note.alignment = TextAnchor.MiddleCenter;
        note.supportRichText = false;
        return (sector, icon, note);
    }

    private static Sprite[] Load()
    {
        var sheet = new Texture2D(2, 2);
        using (var stream = typeof(Face).Assembly.GetManifestResourceStream("icons.png"))
        {
            var bytes = new byte[stream.Length];
            for (var read = 0; read < bytes.Length;) read += stream.Read(bytes, read, bytes.Length - read);
            sheet.LoadImage(bytes);
        }
        var sprites = new Sprite[Names.Length];
        for (var i = 0; i < sprites.Length; i++)
            sprites[i] = Sprite.Create(sheet, new Rect(i * sheet.height, 0, sheet.height, sheet.height), new Vector2(0.5f, 0.5f));
        return sprites;
    }
}
