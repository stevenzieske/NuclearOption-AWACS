using TMPro;
using UnityEngine;
using UnityEngine.UI;

namespace NuclearOptionAwacs;

/// <summary>A third box of the HUD's weapon panel: under the flares and the weapon, built like them,
/// and under the capacitor bar on the aircraft that have one.</summary>
internal sealed class Readout
{
    // In the panel's own units, under its top and left of its right edge. The game's two boxes end 155 down and are 381
    // wide. The dark frame is one picture over the panel, 225 high: its visible part ends 161 down, and the screen's
    // edge cuts it 59 down.
    private const float Top = 165, Width = 381, Right = 2, Pad = 8, Margin = 9, FrameShows = 161, ScreenEdge = 59, Gap = 10;

    private WeaponStatus weapon;
    private RectTransform box;
    private Image frame, longer;
    private TMP_Text words, like;
    private float look;
    private ChargeIndicator charge;
    private float seek;
    private readonly Vector3[] corners = new Vector3[4];

    /// <summary>Every frame. Nothing to say, or no weapon panel: no box, and the frame as the game made it.</summary>
    public void Show(string text)
    {
        var say = !string.IsNullOrEmpty(text);
        if (box == null && say) Build();
        if (box == null) return;
        if (!say)
        {
            if (!box.gameObject.activeSelf) return;
            Shown(false);
            return;
        }
        Shown(true);
        // The HUD's colour is the player's to set, so it is taken over as it is now.
        words.color = like.color;
        words.text = text;
        var height = words.GetPreferredValues(text, Width - 2 * Pad, 0).y + 2 * Pad;
        box.sizeDelta = new Vector2(Width, height);
        var top = Below((RectTransform)box.parent);
        box.anchoredPosition = new Vector2(-Right, -top);
        // Stretched around the screen's edge, so that its top does not come down into view.
        var by = (top + height + Margin - ScreenEdge) / (FrameShows - ScreenEdge);
        var own = ((RectTransform)frame.transform).rect.size;
        longer.rectTransform.sizeDelta = new Vector2(own.x, own.y * by);
        longer.rectTransform.anchoredPosition = new Vector2(0, ScreenEdge * (by - 1));
        longer.color = frame.color;
    }

    /// <summary>Where the box starts: under the game's two boxes, or under the capacitor bar while that shows.</summary>
    private float Below(RectTransform panel)
    {
        // Hidden ones too: it is switched off on aircraft without a capacitor.
        if (charge == null && Time.unscaledTime >= seek)
        {
            seek = Time.unscaledTime + 1;
            charge = Object.FindAnyObjectByType<ChargeIndicator>(FindObjectsInactive.Include);
        }
        if (charge == null || !charge.isActiveAndEnabled) return Top;
        var top = Top;
        foreach (var part in charge.GetComponentsInChildren<Graphic>())
        {
            part.rectTransform.GetWorldCorners(corners);
            top = Mathf.Max(top, panel.rect.yMax - panel.InverseTransformPoint(corners[0]).y + Gap);
        }
        return top;
    }

    /// <summary>The box with our longer copy of the frame behind it, or the game's frame alone.</summary>
    private void Shown(bool on)
    {
        box.gameObject.SetActive(on);
        longer.gameObject.SetActive(on);
        frame.enabled = !on;
    }

    private void Build()
    {
        if (Time.unscaledTime < look) return;
        look = Time.unscaledTime + 1;
        if (weapon == null) weapon = Object.FindAnyObjectByType<WeaponStatus>();
        if (weapon == null) return;
        var panel = weapon.transform.parent;
        frame = panel.GetComponent<Image>();
        var flares = panel.Find("countermeasuresBackground");
        var back = flares == null ? null : flares.GetComponent<Image>();
        var name = flares == null ? null : flares.Find("countermeasureName");
        like = name == null ? null : name.GetComponent<TMP_Text>();
        if (frame == null || back == null || like == null) return;

        var copy = new GameObject("AwacsFrame", typeof(RectTransform));
        copy.transform.SetParent(panel, false);
        // Behind the game's boxes.
        copy.transform.SetAsFirstSibling();
        longer = copy.AddComponent<Image>();
        (longer.sprite, longer.type, longer.raycastTarget) = (frame.sprite, frame.type, false);
        TopRight(longer.rectTransform, Vector2.zero);
        copy.SetActive(false);

        var made = new GameObject("AwacsPicture", typeof(RectTransform));
        made.transform.SetParent(panel, false);
        box = (RectTransform)made.transform;
        TopRight(box, new Vector2(-Right, -Top));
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

    private static void TopRight(RectTransform at, Vector2 from)
    {
        (at.anchorMin, at.anchorMax, at.pivot) = (Vector2.one, Vector2.one, Vector2.one);
        at.anchoredPosition = from;
    }
}
