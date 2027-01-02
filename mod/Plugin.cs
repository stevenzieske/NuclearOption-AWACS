using System;
using System.Collections.Generic;
using System.IO;
using System.Security.Cryptography;
using BepInEx;
using Newtonsoft.Json.Linq;
using UnityEngine;
using Image = UnityEngine.UI.Image;

namespace NuclearOptionAwacs;

/// <summary>
/// Streams what your faction knows to the scope page on this computer. Reads only.
/// Unofficial community modification, not affiliated with Shockfront Studios.
/// </summary>
[BepInPlugin("de.stevenzieske.nuclearoption.awacs", "Nuclear Option AWACS", "0.2.0")]
public class Plugin : BaseUnityPlugin
{
    private readonly Dictionary<Unit, bool> rotors = new Dictionary<Unit, bool>();
    private Server server;
    private FactionHQ side;
    private Sprite sentMap;
    private int mission;
    private float next;
    // Your aircraft, kept past the moment it stops counting as yours, to hear of the ejection.
    private Aircraft flown;
    private uint? ejected;
    // Surface radars that have you: unit id to the time of the last ping.
    private readonly Dictionary<Unit, float> pings = new Dictionary<Unit, float>();
    private string lastError;
    private Settings settings;
    private Wheel wheel;
    private string wheelError;
    // The one gate: from your aircraft's death to your next one, nothing is drawn over the flight.
    private readonly Wreck wreck = new Wreck();
    private MenuButton button;
    private string buttonError;

    private void Awake()
    {
        settings = new Settings(Config);
        wheel = new Wheel(settings, what => server?.Publish("ask", what));
        try { Wheel.Patch(new HarmonyLib.Harmony(Info.Metadata.GUID)); }
        catch (Exception e) { Logger.LogError("the wheel cannot hold the view still: " + e.Message); }
        // Its own try: the bindings line does not depend on the rest.
        try { Binding.Patch(new HarmonyLib.Harmony(Info.Metadata.GUID), Logger.LogError); }
        catch (Exception e) { Logger.LogError("no AWACS menu line in the bindings: " + e.Message); }
        var on = Config.Bind("General", "Enabled", true, "Off: the mod does nothing but keep its row under MODS. Applies after a restart.");
        ModsHub.Register("AWACS", () => button?.Label ?? "START SCOPE", () => server != null && button.Usable, _ =>
        {
            button.Click();
            return false;
        }, on, on.Value, SettingsRows.Make(settings, wheel));
        if (!on.Value) return;
        try
        {
            server = new Server(Token());
            button = new MenuButton(Path.Combine(Paths.ConfigPath, "NuclearOptionAwacs.start"), () => server.Pages() > 0);
            server.Start();
            settings.Changed += SendSettings;
            SendSettings();
            Logger.LogInfo("streaming on 127.0.0.1:42680; the token is in BepInEx/config/NuclearOptionAwacs.token.txt");
        }
        catch (Exception e)
        {
            server = null;
            Logger.LogError("cannot start the stream: " + e);
        }
    }

    /// <summary>Kept, so that a page that comes later is told too.</summary>
    private void SendSettings() => server?.Publish("settings", settings.Json(), true);

    private void OnDestroy() => server?.Stop();

    private string Token()
    {
        var path = Path.Combine(Paths.ConfigPath, "NuclearOptionAwacs.token.txt");
        // An empty or broken file would open the server to any path, so only a whole token is reused.
        var saved = File.Exists(path) ? File.ReadAllText(path).Trim() : "";
        if (saved.Length == 48) return saved;
        var bytes = new byte[24];
        using (var random = RandomNumberGenerator.Create()) random.GetBytes(bytes);
        var token = BitConverter.ToString(bytes).Replace("-", "").ToLowerInvariant();
        File.WriteAllText(path, token);
        return token;
    }

    private void Update()
    {
        try { ModsHub.Update(); }
        catch (Exception e)
        {
            if (e.ToString() != buttonError) Logger.LogError(buttonError = e.ToString());
        }
        if (server == null) return;
        // Every frame, or a press between two snapshots is missed.
        try { Menu(); }
        catch (Exception e)
        {
            if (e.ToString() != wheelError) Logger.LogError(wheelError = e.ToString());
        }
        try { button.Update(Time.unscaledTime); }
        catch (Exception e)
        {
            if (e.ToString() != buttonError) Logger.LogError(buttonError = e.ToString());
        }
        if (Time.unscaledTime < next) return;
        next = Time.unscaledTime + 0.5f;
        try
        {
            if (!GameManager.GetLocalHQ(out var hq))
            {
                // Not ==: a destroyed FactionHQ equals null in Unity, and the page must still hear that the mission ended.
                if (ReferenceEquals(side, null)) return;
                side = null;
                sentMap = null;
                Forget();
                server.Publish("map", "null", true);
                server.Publish("state", "null", true);
                return;
            }
            if (hq != side)
            {
                side = hq;
                sentMap = null;
                Forget();
                mission++;
            }
            SendMap();
            SendState(hq);
        }
        catch (Exception e)
        {
            // A game update can break a read; say it once instead of twice a second.
            if (e.ToString() != lastError) Logger.LogError(lastError = e.ToString());
        }
    }

    /// <summary>What the scope reported, and the wheel.</summary>
    private void Menu()
    {
        while (server.TryTake(out var report))
            if (!settings.Import(report)) wheel.Heard(report);
        if (!GameManager.GetLocalAircraft(out var aircraft)) aircraft = null;
        // The game drops its HUD when the pilot dies or ejects, which can be well before the aircraft counts as
        // disabled. Returned to the hangar is disabled too, but not lost.
        wreck.Update(aircraft == null ? (bool?)null : aircraft.unitState == Unit.UnitState.Returned
            || !(aircraft.disabled || aircraft.HasEjected() || aircraft.pilots[0].dead));
        wheel.Update(!ReferenceEquals(side, null) && !wreck.Is);
    }

    private void SendState(FactionHQ hq)
    {
        var units = new JArray();
        var targets = new JArray();
        var incoming = new JArray();
        uint? me = null;
        var missiles = new List<Missile>();
        float? agl = null, hdg = null;
        var gear = false;
        var vtol = false;
        var hud = SceneSingleton<CombatHUD>.i;
        var singer = new JArray();
        var seekers = new JObject();
        var mud = new JArray();
        float? fuel = null;
        int? ammo = null;
        JObject home = null;

        // Read before a new aircraft replaces the one that was ejected from.
        if (flown != null && flown.HasEjected()) ejected = flown.persistentID.Id;

        if (GameManager.GetLocalAircraft(out var aircraft) && aircraft != null && !aircraft.disabled)
        {
            me = aircraft.persistentID.Id;
            agl = aircraft.radarAlt;
            hdg = aircraft.transform.eulerAngles.y;
            gear = aircraft.gearDeployed;
            // Rotors too: the game's flag is what its fixed-wing AI asks, and may be unset on a helicopter.
            vtol = aircraft.GetAircraftParameters().verticalLanding || Kind(aircraft) == "heli";
            Listen(aircraft);
            if (!aircraft.HasEjected()) ejected = null;
            fuel = aircraft.GetFuelLevel();
            ammo = Ordnance(aircraft);
            home = Home(hq, aircraft);
            foreach (var ping in pings)
                if (ping.Key != null && !ping.Key.disabled && Time.timeSinceLevelLoad - ping.Value < 4) // as long as the game keeps its own marker
                {
                    var from = aircraft.GlobalPosition();
                    var at = ping.Key.GlobalPosition();
                    var bearing = (Math.Atan2(at.x - from.x, at.z - from.z) * 180 / Math.PI + 360) % 360;
                    // The bearing only, as the warning receiver shows it.
                    mud.Add(new JObject { ["id"] = ping.Key.persistentID.Id, ["bearing"] = Math.Round(bearing) });
                }
            var warning = aircraft.GetMissileWarningSystem();
            if (warning != null)
                foreach (var missile in warning.knownMissiles)
                    if (missile != null)
                    {
                        missiles.Add(missile);
                        incoming.Add(missile.persistentID.Id);
                        // What the warning names: how it guides, which decides how you defend.
                        seekers[missile.persistentID.Id.ToString()] = missile.GetSeekerType();
                        if (FromSurface(missile)) singer.Add(missile.persistentID.Id);
                    }
            if (hud != null)
                foreach (var target in hud.TargetList)
                    if (target != null) targets.Add(target.persistentID.Id);
        }

        foreach (var id in hq.factionUnits)
            if (UnitRegistry.TryGetUnit(id, out var unit) && OnMap(unit))
                units.Add(Describe(unit, "own", unit.GlobalPosition(), true, 0));

        foreach (var entry in hq.trackingDatabase)
        {
            if (!UnitRegistry.TryGetUnit(entry.Key, out var unit) || !OnMap(unit) || unit.NetworkHQ == hq) continue;
            var track = entry.Value;
            var observed = track.Observed();
            // Never GetPosition(): it writes the game's track.
            units.Add(Describe(unit, unit.NetworkHQ == null ? "neutral" : "hostile",
                observed ? unit.GlobalPosition() : track.lastKnownPosition, observed, Time.timeSinceLevelLoad - track.lastSpottedTime));
        }

        // The map also draws missiles coming at you that have no track, at their true position.
        foreach (var missile in missiles)
            if (OnMap(missile) && !hq.factionUnits.Contains(missile.persistentID) && !hq.trackingDatabase.ContainsKey(missile.persistentID))
                units.Add(Describe(missile, "hostile", missile.GlobalPosition(), true, 0));

        // Only what is sent may be named as a target: a seeker can go for something your map does not show.
        var sent = new HashSet<uint>();
        foreach (JObject entry in units) sent.Add((uint)entry["id"]);
        foreach (JObject entry in units) Arm(entry, hq, me, sent);

        server.Publish("state", new JObject
        {
            ["mission"] = mission,
            ["time"] = Math.Round(Time.timeSinceLevelLoad, 2),
            // How the game pauses, alone or for a whole server: its TimeScaleManager sets this to 0.
            ["paused"] = Time.timeScale == 0f,
            ["jam"] = hud != null ? Math.Round(hud.jamAccumulation, 2) : 0,
            ["me"] = me,
            ["hdg"] = hdg == null ? (double?)null : Math.Round(hdg.Value),
            ["gear"] = gear,
            // Lifts and lands straight up and down: the tower has other words for it.
            ["vtol"] = vtol,
            ["bases"] = Bases(hq),
            ["home"] = home,
            ["fuel"] = fuel == null ? (double?)null : Math.Round(fuel.Value, 3),
            ["ammo"] = ammo,
            ["ejected"] = ejected,
            ["mud"] = mud,
            ["singer"] = singer,
            ["drop"] = FlightPlan.Drop(),
            ["seekers"] = seekers,
            // Height above the ground: the check-in waits until you are in the air.
            ["agl"] = agl == null ? (double?)null : Math.Round(agl.Value, 1),
            ["targets"] = targets,
            ["incoming"] = incoming,
            ["units"] = units,
        }.ToString(Newtonsoft.Json.Formatting.None), true);
    }

    private static bool OnMap(Unit unit) => unit != null && !unit.disabled && unit.definition.mapIconSize > 0
        && !(unit is PilotDismounted && SceneSingleton<MapOptions>.i != null && !SceneSingleton<MapOptions>.i.showPilotIcons);

    private JObject Describe(Unit unit, string side, GlobalPosition at, bool seen, float age) => new JObject
    {
        ["id"] = unit.persistentID.Id,
        ["side"] = side,
        ["kind"] = Kind(unit),
        ["name"] = unit.definition.unitName,
        ["x"] = Math.Round(at.x),
        ["z"] = Math.Round(at.z),
        ["alt"] = Math.Round(at.y),
        ["seen"] = seen,
        ["age"] = Math.Round(age, 1),
    };

    /// <summary>Nothing of the last mission or side carries over.</summary>
    private void Forget()
    {
        wreck.Forget();
        rotors.Clear();
        pings.Clear();
        if (flown != null) flown.onRadarWarning -= Pinged;
        flown = null;
        ejected = null;
    }

    private void Listen(Aircraft aircraft)
    {
        if (aircraft == flown) return;
        if (flown != null) flown.onRadarWarning -= Pinged;
        flown = aircraft;
        Logger.LogInfo($"Flying {aircraft.definition.unitName}: vertical landing {aircraft.GetAircraftParameters().verticalLanding}, rotors {Kind(aircraft) == "heli"}");
        pings.Clear();
        flown.onRadarWarning += Pinged;
    }

    private void Pinged(Aircraft.OnRadarWarning warning)
    {
        var emitter = warning.emitter;
        if (emitter != null && warning.detected && warning.isTarget && !(emitter is Aircraft) && !(emitter is Missile))
            pings[emitter] = Time.timeSinceLevelLoad;
    }

    /// <summary>A radar-guided missile from something that does not fly.</summary>
    private static bool FromSurface(Missile missile)
    {
        var seeker = missile.GetSeekerType();
        return (seeker == "ARH" || seeker == "SARH")
            && UnitRegistry.TryGetUnit(missile.ownerID, out var owner) && !(owner is Aircraft);
    }

    /// <summary>Missiles, bombs and rockets left on your aircraft; guns do not count.</summary>
    private static int Ordnance(Aircraft aircraft)
    {
        var left = 0;
        foreach (var station in aircraft.weaponStations)
        {
            var info = station?.WeaponInfo;
            if (info != null && !(info.gun || info.cargo || info.troops || info.jammer || info.energy || info.sling || info.jato || info.rearmGround || info.rearmShip))
                left += station.Ammo;
        }
        return left;
    }

    /// <summary>Your side's airbases with their runways as [x1, z1, x2, z2, reversible, takeoff, landing], for the tower.</summary>
    private static JArray Bases(FactionHQ hq)
    {
        var bases = new JArray();
        foreach (var airbase in hq.GetAirbases())
        {
            if (airbase == null || airbase.disabled || airbase.center == null) continue;
            var runways = new JArray();
            foreach (var runway in airbase.runways)
            {
                if (runway == null || runway.Start == null || runway.End == null) continue;
                var start = runway.Start.position.ToGlobalPosition();
                var end = runway.End.position.ToGlobalPosition();
                runways.Add(new JArray(Math.Round(start.x), Math.Round(start.z), Math.Round(end.x), Math.Round(end.z), runway.Reversable, runway.Takeoff, runway.Landing));
            }
            var at = airbase.center.position.ToGlobalPosition();
            bases.Add(new JObject { ["x"] = Math.Round(at.x), ["z"] = Math.Round(at.z), ["runways"] = runways });
        }
        return bases;
    }

    /// <summary>Where this aircraft can land, the nearest first, asked of the game as its HUD asks: a runway level and long
    /// enough for the weight, a deck that will do, or a pad large enough. Null: nowhere.</summary>
    private static JObject Home(FactionHQ hq, Aircraft aircraft)
    {
        var parameters = aircraft.GetAircraftParameters();
        var query = new RunwayQuery
        {
            RunwayType = RunwayQueryType.Any,
            MinSize = parameters.takeoffDistance,
            TailHook = aircraft.weaponManager != null && aircraft.weaponManager.HasTailHook(),
            LandingSpeed = Mathf.Sqrt(aircraft.GetMass() / aircraft.definition.aircraftInfo.maxWeight) * parameters.takeoffSpeed,
        };
        var airbase = hq.GetNearestAirbase(aircraft.transform.position, query);
        if (airbase == null || airbase.center == null) return null;
        var at = airbase.center.position.ToGlobalPosition();
        return new JObject { ["x"] = Math.Round(at.x), ["z"] = Math.Round(at.z) };
    }

    /// <summary>What the calls about weapons need: your own missiles and bombs, and how far an enemy's air defence reaches.</summary>
    private static void Arm(JObject entry, FactionHQ hq, uint? me, HashSet<uint> sent)
    {
        if (!UnitRegistry.TryGetUnit(new PersistentID { Id = (uint)entry["id"] }, out var unit)) return;
        if (unit is Missile missile)
        {
            if (me == null || missile.ownerID.Id != me) return;
            var weapon = Weapon(missile);
            if (weapon == null) return;
            entry["weapon"] = weapon;
            if (missile.targetID.IsValid && sent.Contains(missile.targetID.Id)) entry["target"] = missile.targetID.Id;
        }
        else if (unit.NetworkHQ != null && unit.NetworkHQ != hq && !(unit is Aircraft))
        {
            var reach = unit.GetMaxRangeAntiAir();
            if (reach > 0) entry["reach"] = Math.Round(reach);
        }
    }

    private static string Weapon(Missile missile)
    {
        var info = missile.GetWeaponInfo();
        if (info == null || info.cargo || info.troops || info.jammer) return null;
        if (info.bomb || info.glideBomb) return "bomb";
        var seeker = missile.GetSeekerType();
        if (seeker == "ARAD") return "antiradar";
        if (info.effectiveness.antiAir <= info.effectiveness.antiSurface) return "surface";
        return seeker == "ARH" ? "radar" : seeker == "SARH" ? "semiradar" : "heat";
    }

    private string Kind(Unit unit)
    {
        if (unit is Missile) return "missile";
        if (unit is Ship) return "ship";
        if (unit is GroundVehicle) return "vehicle";
        if (unit is Building) return "building";
        if (!(unit is Aircraft)) return "other";
        if (!rotors.TryGetValue(unit, out var rotor)) rotors[unit] = rotor = unit.GetComponentInChildren<RotorShaft>() != null;
        return rotor ? "heli" : "air";
    }

    private void SendMap()
    {
        var map = SceneSingleton<DynamicMap>.i;
        if (map == null || map.mapImage == null) return;
        var image = map.mapImage.GetComponent<Image>();
        if (image == null || image.sprite == null || image.sprite == sentMap) return;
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
        var jpg = copy.EncodeToJPG(80);
        Destroy(copy);
        sentMap = sprite;

        // The inverse of the game's own DynamicMap.LoadMapImage: the picture is centred on x 0, z 0.
        var size = image.rectTransform.sizeDelta * (81920f / 900f);
        server.Publish("map", new JObject
        {
            ["name"] = sprite.name,
            ["width"] = Math.Round(size.x),
            ["height"] = Math.Round(size.y),
            ["image"] = "data:image/jpeg;base64," + Convert.ToBase64String(jpg),
        }.ToString(Newtonsoft.Json.Formatting.None), true);
    }
}
