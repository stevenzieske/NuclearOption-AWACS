using TMPro;
using UnityEngine;
using UnityEngine.UI;

namespace NuclearOptionAwacs;

/// <summary>A third box of the HUD's weapon panel: under the flares and the weapon, built like them.</summary>
internal sealed class Readout
{
    // In the panel's own units, under its top and left of its right edge. The game's two boxes end 155 down and are 381
    // wide. The dark frame is one picture stretched over the panel, and its visible part ends 161 of 225 down.
    private const float Top = 165, Width = 381, Right = 2, Pad = 8, Margin = 9, FrameShows = 161;

    private WeaponStatus weapon;
    private RectTransform panel, box;
    private Vector2 own;
    private TMP_Text words, like;
    private float look;

    /// <summary>Every frame. Nothing to say, or no weapon panel: no box, and the panel as the game made it.</summary>
    public void Show(string text)
    {
        var say = !string.IsNullOrEmpty(text);
        if (box == null && say) Build();
        if (box == null) return;
        if (!say)
        {
            if (!box.gameObject.activeSelf) return;
            box.gameObject.SetActive(false);
            panel.sizeDelta = own;
            return;
        }
        box.gameObject.SetActive(true);
        // The HUD's colour is the player's to set, so it is taken over as it is now.
        words.color = like.color;
        words.text = text;
        var height = words.GetPreferredValues(text, Width - 2 * Pad, 0).y + 2 * Pad;
        box.sizeDelta = new Vector2(Width, height);
        // The panel hangs from its top right corner, so only its frame grows, downwards: the game's boxes stay put.
        panel.sizeDelta = new Vector2(own.x, own.y * (Top + height + Margin) / FrameShows);
    }

    private void Build()
    {
        if (Time.unscaledTime < look) return;
        look = Time.unscaledTime + 1;
        if (weapon == null) weapon = Object.FindAnyObjectByType<WeaponStatus>();
        if (weapon == null) return;
        panel = (RectTransform)weapon.transform.parent;
        var flares = panel.Find("countermeasuresBackground");
        var back = flares == null ? null : flares.GetComponent<Image>();
        var name = flares == null ? null : flares.Find("countermeasureName");
        like = name == null ? null : name.GetComponent<TMP_Text>();
        if (back == null || like == null) return;
        own = panel.sizeDelta;

        var made = new GameObject("AwacsPicture", typeof(RectTransform));
        made.transform.SetParent(panel, false);
        box = (RectTransform)made.transform;
        (box.anchorMin, box.anchorMax, box.pivot) = (Vector2.one, Vector2.one, Vector2.one);
        box.anchoredPosition = new Vector2(-Right, -Top);
        var tint = made.AddComponent<Image>();
        (tint.sprite, tint.type, tint.color, tint.raycastTarget) = (back.sprite, back.type, back.color, false);
        made.SetActive(false);

        words = Object.Instantiate(like, box);
        words.gameObject.SetActive(true);
        var at = words.rectTransform;
        (at.anchorMin, at.anchorMax, at.pivot) = (Vector2.zero, Vector2.one, new Vector2(0.5f, 0.5f));
        (at.offsetMin, at.offsetMax, at.localScale) = (new Vector2(Pad, Pad), new Vector2(-Pad, -Pad), Vector3.one);
        words.fontSize = like.fontSize * like.transform.localScale.x;
        words.alignment = TextAlignmentOptions.TopLeft;
        words.textWrappingMode = TextWrappingModes.Normal;
        words.overflowMode = TextOverflowModes.Overflow;
        // It shows words that came from the page.
        words.richText = false;
    }
}
