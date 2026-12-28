using TMPro;
using UnityEngine;
using UnityEngine.UI;

namespace NuclearOptionAwacs;

/// <summary>A third box of the HUD's weapon panel: under the flares and the weapon, built like them.</summary>
internal sealed class Readout
{
    // In the panel's own units, under its top and left of its right edge. The game's two boxes end 155 down and are 381
    // wide; the dark frame behind them ends a little lower, its bottom left corner 397 from the right.
    private const float Top = 165, Width = 381, Right = 2, Pad = 8, FrameTop = 145, FrameWidth = 397, Margin = 9;

    private WeaponStatus weapon;
    private GameObject box;
    private RectTransform tint;
    private TMP_Text words, like;
    private float look;

    /// <summary>Every frame. Nothing to say, or no weapon panel: no box.</summary>
    public void Show(string text)
    {
        if (box == null && !string.IsNullOrEmpty(text)) Build();
        if (box == null) return;
        box.SetActive(!string.IsNullOrEmpty(text));
        if (!box.activeSelf) return;
        // The HUD's colour is the player's to set, so it is taken over as it is now.
        words.color = like.color;
        words.text = text;
        var height = words.GetPreferredValues(text, Width - 2 * Pad, 0).y + 2 * Pad;
        tint.sizeDelta = new Vector2(Width, height);
        ((RectTransform)box.transform).sizeDelta = new Vector2(FrameWidth, Top - FrameTop + height + Margin);
    }

    private void Build()
    {
        if (Time.unscaledTime < look) return;
        look = Time.unscaledTime + 1;
        if (weapon == null) weapon = Object.FindAnyObjectByType<WeaponStatus>();
        if (weapon == null) return;
        var panel = weapon.transform.parent;
        var flares = panel.Find("countermeasuresBackground");
        var back = flares == null ? null : flares.GetComponent<Image>();
        var name = flares == null ? null : flares.Find("countermeasureName");
        like = name == null ? null : name.GetComponent<TMP_Text>();
        if (back == null || like == null) return;

        // The panel's frame, carried on downwards around the third box. Behind the game's boxes, which it reaches under.
        box = new GameObject("AwacsPicture", typeof(RectTransform));
        box.transform.SetParent(panel, false);
        box.transform.SetAsFirstSibling();
        TopRight((RectTransform)box.transform, 0, FrameTop);
        Fill(box, back).color = new Color32(0x12, 0x17, 0x1C, 0xE6);

        var tinted = new GameObject("tint", typeof(RectTransform));
        tinted.transform.SetParent(box.transform, false);
        tint = (RectTransform)tinted.transform;
        TopRight(tint, Right, Top - FrameTop);
        Fill(tinted, back).color = back.color;

        words = Object.Instantiate(like, tinted.transform);
        words.gameObject.SetActive(true);
        Stretch(words.gameObject, Pad);
        words.rectTransform.localScale = Vector3.one;
        words.fontSize = like.fontSize * like.transform.localScale.x;
        words.alignment = TextAlignmentOptions.TopLeft;
        words.textWrappingMode = TextWrappingModes.Normal;
        words.overflowMode = TextOverflowModes.Overflow;
        // It shows words that came from the page.
        words.richText = false;
    }

    private static Image Fill(GameObject part, Image like)
    {
        var image = part.AddComponent<Image>();
        (image.sprite, image.type, image.raycastTarget) = (like.sprite, like.type, false);
        return image;
    }

    private static void TopRight(RectTransform at, float fromRight, float fromTop)
    {
        (at.anchorMin, at.anchorMax, at.pivot) = (Vector2.one, Vector2.one, Vector2.one);
        at.anchoredPosition = new Vector2(-fromRight, -fromTop);
    }

    private static void Stretch(GameObject part, float inset)
    {
        var at = (RectTransform)part.transform;
        (at.anchorMin, at.anchorMax, at.pivot) = (Vector2.zero, Vector2.one, new Vector2(0.5f, 0.5f));
        (at.offsetMin, at.offsetMax) = (new Vector2(inset, inset), new Vector2(-inset, -inset));
    }
}
