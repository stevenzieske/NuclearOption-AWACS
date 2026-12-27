using System;
using System.Collections.Generic;
using System.IO;
using System.Text;
using BepInEx;
using UnityEngine;
using UnityEngine.UI;
using Image = UnityEngine.UI.Image;

namespace NuclearOptionAwacs;

/// <summary>
/// Spike: writes what your faction knows once a second to BepInEx/awacs-spike.log and the map picture once per map
/// to BepInEx/awacs-map.png. Reads only. Unofficial community modification, not affiliated with Shockfront Studios.
/// </summary>
[BepInPlugin("de.stevenzieske.nuclearoption.awacs", "Nuclear Option AWACS spike", "0.1.0")]
public class Plugin : BaseUnityPlugin
{
    private StreamWriter log;
    private FactionHQ side;
    private Sprite savedMap;
    private float next;
    private string lastError;

    private void Awake()
    {
        log = new StreamWriter(Path.Combine(Paths.BepInExRootPath, "awacs-spike.log"), false) { AutoFlush = true };
        Logger.LogInfo("loaded");
    }

    private void OnDestroy() => log?.Dispose();

    private void Update()
    {
        if (Time.unscaledTime < next) return;
        next = Time.unscaledTime + 1;
        try
        {
            SaveMap();
            Dump();
        }
        catch (Exception e)
        {
            // A game update can break a read; say it once instead of every second.
            if (e.ToString() != lastError) Logger.LogError(lastError = e.ToString());
        }
    }

    private void Dump()
    {
        if (!GameManager.GetLocalHQ(out var hq))
        {
            side = null;
            return;
        }
        if (hq != side)
        {
            side = hq;
            log.WriteLine("== new side or mission");
        }

        (float X, float Z)? own = null;
        var hud = SceneSingleton<CombatHUD>.i;
        var text = new StringBuilder();
        var warned = "";
        var incoming = new List<Missile>();
        if (GameManager.GetLocalAircraft(out var aircraft) && aircraft != null && !aircraft.disabled)
        {
            var at = aircraft.GlobalPosition();
            own = (at.x, at.z);
            var warning = aircraft.GetMissileWarningSystem();
            if (warning != null)
                foreach (var missile in warning.knownMissiles)
                    if (missile != null)
                    {
                        warned += " " + missile.persistentID;
                        incoming.Add(missile);
                    }
        }
        text.AppendLine($"== {DateTime.Now:HH:mm:ss} jam {(hud != null ? hud.jamAccumulation : 0):0.00} missiles at you:{warned}");

        foreach (var id in hq.factionUnits)
            if (UnitRegistry.TryGetUnit(id, out var unit) && OnMap(unit))
                Add(text, "own", unit, unit.GlobalPosition(), true, 0, own);

        foreach (var entry in hq.trackingDatabase)
        {
            if (!UnitRegistry.TryGetUnit(entry.Key, out var unit) || !OnMap(unit) || unit.NetworkHQ == hq) continue;
            var track = entry.Value;
            var observed = track.Observed();
            // Never GetPosition(): it writes the game's track.
            Add(text, unit.NetworkHQ == null ? "neutral" : "hostile", unit, observed ? unit.GlobalPosition() : track.lastKnownPosition, observed,
                Time.timeSinceLevelLoad - track.lastSpottedTime, own);
        }
        // The map also draws missiles coming at you that have no track, at their true position.
        foreach (var missile in incoming)
            if (OnMap(missile) && !hq.factionUnits.Contains(missile.persistentID) && !hq.trackingDatabase.ContainsKey(missile.persistentID))
                Add(text, "incoming", missile, missile.GlobalPosition(), true, 0, own);
        log.Write(text.ToString());
    }

    private static bool OnMap(Unit unit) => unit != null && !unit.disabled && unit.definition.mapIconSize > 0
        && !(unit is PilotDismounted && SceneSingleton<MapOptions>.i != null && !SceneSingleton<MapOptions>.i.showPilotIcons);

    private static void Add(StringBuilder text, string label, Unit unit, GlobalPosition at, bool observed, float age, (float X, float Z)? own) =>
        text.AppendLine(Report.Line(label, unit.persistentID.ToString(), unit.definition.unitName, at.x, at.y, at.z, observed, age, own));

    private void SaveMap()
    {
        var map = SceneSingleton<DynamicMap>.i;
        if (map == null || map.mapImage == null) return;
        var image = map.mapImage.GetComponent<Image>();
        if (image == null || image.sprite == null || image.sprite == savedMap) return;
        var sprite = image.sprite;

        // The game's texture is not readable, so copy it through the GPU.
        var texture = sprite.texture;
        var target = RenderTexture.GetTemporary(texture.width, texture.height, 0);
        var before = RenderTexture.active;
        Graphics.Blit(texture, target);
        RenderTexture.active = target;
        var rect = sprite.textureRect;
        var copy = new Texture2D((int)rect.width, (int)rect.height, TextureFormat.RGB24, false);
        copy.ReadPixels(rect, 0, 0);
        RenderTexture.active = before;
        RenderTexture.ReleaseTemporary(target);
        File.WriteAllBytes(Path.Combine(Paths.BepInExRootPath, "awacs-map.png"), copy.EncodeToPNG());
        Destroy(copy);
        savedMap = sprite;

        // The inverse of the game's own DynamicMap.LoadMapImage: the picture is centred on x 0, z 0.
        var size = image.rectTransform.sizeDelta * (81920f / 900f);
        log.WriteLine($"== map {(int)rect.width}x{(int)rect.height}px covers {size.x:0} x {size.y:0} m");
    }
}
