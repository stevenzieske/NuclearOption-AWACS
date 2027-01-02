# Nuclear Option AWACS: plan

A live AWACS scope for [Nuclear Option](https://store.steampowered.com/app/2168680/) on a second monitor, with a spoken controller from a local TTS model. Nothing is built yet. Researched 2026-12-27.

## Goals

1. A radar screen that looks and reads like a NATO air surveillance console.
2. Radio calls like a real AWACS controller, in a male or female voice that sounds as human as possible.
3. Nothing the player cannot see in game (own sensors or datalink) is ever drawn or spoken.
4. Everything runs on this PC. No cloud service.

Not in the first version: voice input (you ask with the wheel in the game), a controller role for friends over LAN, commands to the game.

## Architecture

| Part | Tech | Job |
|---|---|---|
| Mod | C#, BepInEx 5 | reads what your faction knows, streams it on `127.0.0.1` (server-sent events, token) |
| Scope | TypeScript, Preact, Vite | draws the scope, decides what to call, plays the audio |
| Voice service | small local process, language follows the chosen model | text and voice in, audio out; serves the built page |

The scope opens in a browser, full screen on the second monitor. The call logic lives with the scope, so it can only speak about what the scope received.

Reuse from `~/Projects/SeaPower-Calculator` (`master`): the mod's server with token and origin check (`mod/Server.cs`; it accepts only `Origin: null`, so allow exactly the voice service's origin, and give the voice service the same Host, Origin and token checks), symbol paths (`src/symbols.ts`), map pan and zoom, incoming warnings, event log.

## Visibility rule

The rule is what the in-game map shows. The mod is the only place that filters: what it does not send cannot leak.

- Side: only `GameManager.GetLocalHQ`. No local side, nothing is sent. On a side or mission change, history, call queue and kept events are cleared.
- Send your own faction's units, plus the entries of your `FactionHQ.trackingDatabase`. Skip units the map skips (`disabled`, `mapIconSize <= 0`).
- Position of a hostile: the true position only while `TrackingInfo.Observed()` is true, as the map does. Otherwise `TrackingInfo.lastKnownPosition`, which is what the map draws. Send `observed` and the age.
- Do not use `GetPosition()` / `TryGetKnownPosition` alone: they return the true position for 4 s after a spot.
- Heading and speed are computed from the positions sent.
- Lost tracks: the database seems to keep an entry until the unit dies or changes side. So `FADED`, reacquire and dropping a track go by `Observed()` and age. A removed entry is never called and never vanishes at once, or you would learn of a kill you did not see.
- Missiles: those with a map icon, plus `MissileWarning.knownMissiles` of your aircraft, which the map draws at their true position. Skip dismounted pilots when the map hides them.
- Joining a server late, the server's spot times are ahead of your clock: ages come out negative and `Observed()` stays true for a while, as on the map. Age and fade logic must handle that.
- Jamming: while `CombatHUD.jamAccumulation > 0` the map scatters its icons. Send the value; the scope scatters its symbols as far as the map does, withholds bearings, ranges, speeds and groups, and later holds position calls.
- Test: a recorded snapshot, and a side-by-side check with the in-game map with radar on, off and jammed. Repeat it after each game update.

These come from reading the installed `Assembly-CSharp.dll`, not from running the game.

## Scope and symbology

Standard: APP-6 / MIL-STD-2525 air track symbols, the published NATO set. The exact screens of a real E-3 console were not found in public sources, so the layout is modelled on air surveillance scopes, not copied from one.

- Background: the in-game map (`DynamicMap.mapImage`, sent by the mod once per mission, never stored in the repo), aligned to world coordinates, with pan and zoom. Dimmed so symbols stay readable, with a brightness control down to plain black.
- Friend cyan, hostile red, neutral green. The game's map always shows type and side, so there are no unknown tracks.
- Each track: symbol, velocity leader (distance flown in the next 15, 30 or 60 s, or off; 30 s by default), history dots, data block (track number or callsign, altitude in hundreds of feet, speed in knots, type).
- Bullseye: a point you set by clicking, remembered per map (default: map centre). The game code has no "bullseye" text. It can be switched off (setting `awacs.bulls`): then the scope and the calls give every position as BRAA from your own aircraft, and no call says "bullseye". While you have no aircraft (not spawned) there is nothing to measure from: the scope falls back to the bullseye, and the controller stays silent until you spawn, then gives the picture.
- Range rings and compass rose.
- Groups bracketed with their count; your own aircraft marked apart.
- Click a track to hook it: readout with BRAA from you and position from bullseye.
- Declutter switches, range scale, track list, alert line.
- Units: feet, knots, nautical miles; metric as a setting.
- Data blocks do not jump: one of four fixed corners, kept while it fits.

General UI (top bar, settings, buttons, dialogs, status bar) follows the T-Rext design system, with light and dark theme. The scope stays dark in both. Extend the existing `MapSymbol` and `LiveMap` components, and sync changes back with the `design-system-sync` skill.

## Wheel and picture text in the game

Built 2026-12-28, not yet tried in flight. The mod builds its wheel from the parts of the game's own radial menu (same place, ring, colours and font), binds it through an input action of its own (id 9000, added to Rewired before it starts), which is one line in the game's bindings screen, and shows the last picture call as a third box of the HUD's weapon panel. The box also carries the page's status messages, above the call, and says "Scope not connected" after a scope that had reported stops, or while the wheel is open. The wheel itself shows no status. The wheel needs that game menu, so it opens only where the game has one. The controller's settings are the mod's (see *Settings*), so the wheel writes those itself; voice on or off, range, centre and bullseye are the page's: for them the wheel sends commands on the stream (`ask` events, which phones never get). The page reports its state and the picture text back by `POST` to the mod, with the same token, `Origin` and `Host` checks, at most 4 KB. The mod drops a page it has not heard for 12 s. The mod still changes nothing in the game beyond holding the view still while the wheel is open.

## Settings

`mod/Settings.cs` owns the controller's settings as config entries with their ranges and help; `mod/SettingsRows.cs` shows them behind the gear in the **Mods** window. Not yet tried in the game. The scope's own display settings, the token, sharing and recordings stay in the browser.

- The mod publishes all of them as one kept `settings` event, at the start and on every change. The page checks each value (`src/settings.ts`) and keeps the last ones in `localStorage`, so that it goes on with them under an older mod.
- Until `Imported` is true the event says `adopt`: the page posts what it had stored instead of applying the event. The mod takes only known keys, clamps numbers, cleans callsigns (30 characters, no control characters), fills only what is still at its default, and ignores later ones. No new port, endpoint or token.
- Phones never get the event: the share service passes on only `map` and `state`.
- **Play** is an `ask` command (`try`) to the page, which makes the sound.

## The shared Mods window

`mod/ModsHub.cs` is the same file in Flight Plan Manager and Loadout Presets. Each mod puts a row into `AppDomain` data under `stevenzieske.nuclearoption.mods.v1`, as an array of framework types. Element 6, which an older copy ignores and a newer one checks the length for, holds the settings behind the row's gear: an array each of tab, kind (`choice`, `step`, `text`, `button`), name, help, value, action and usable, as strings and delegates. A kind a copy does not know shows its name only.

## Calls

Brevity after the public multi-service brevity codes (ATP 1-02.1). Check wording and aspect limits against the current publication before writing the rules.

| Call | When |
|---|---|
| `PICTURE` | at mission start and again every N minutes ± M, drawn at random (default 5 ± 1): groups from bullseye, or BRAA from you with the bullseye off |
| `BOGEY DOPE` | on request: BRAA of the nearest group from you |
| `DECLARE` | on request for your selected targets in game, up to three: side, type, BRA, altitude, aspect, heading, speed; for a ground target, the distance to stay outside of any air defence (reach 4 km or more) within 3 nm of it, so a radar stands for its launchers |
| `THREAT` | a hostile group comes inside the threat distance (15 nm, set from 2 to 200) and you are not yet engaging it |
| `NEW GROUP` / `POP-UP` | new track; pop-up when it appears close |
| `TRIPWIRE` | a hostile group crosses your own line, 2 to 200 nm from you, off by default; once per group (wording not checked against the manual) |
| `MERGED` | you and a hostile are within the merged distance (3 nm, set from 1 to 20) |
| `FADED` | a track is lost |

Example: "Viper one one, Magic, threat, group BRAA two seven zero, fifteen, eight thousand, hot, hostile."

Rules:

- Small talk (check-in, tower, replies, splash) varies in wording, greetings by the clock; tactical calls, clearances and brevity words stay fixed. A setting, on by default.
- A queued call expires (15 to 60 s by kind, in mission time), and a weapon call is dropped once the weapon is gone. Landing calls need an approach: within 5 nm, under 600 m, lined up with a runway, or all but on the base.
- Grouping: contacts within 3 nm are one group.
- Priority queue: `THREAT` interrupts, the rest wait. A call is rebuilt from current data right before it is spoken, and dropped if it is no longer true.
- No repeats: per group, a new call only on a real change or after a set time.
- Numbers are written out the radio way before synthesis ("zero niner zero").
- Settings in the game: voice, volume, background sounds, callsigns, urgent delivery on or off, each type of call on or off, the picture interval.

**Player requests** (built 2026-12-28, not yet tried in flight): `BOGEY DOPE`, `DECLARE` (your selected target in game) and `PICTURE`, by the wheel in the game. The mod sends an `ask` event on the stream; the scope speaks your line, then the answer. No answer before the check-in.

## Ground attack and weapon calls

Built 2026-12-27, not yet tried in flight (step 1 below). A real AWACS says little about ground targets (a JTAC or FAC(A) runs the attack) and the weapon words are the pilot's. The controller here acknowledges them and adds what a game needs.

| Call | When | Said (position as in the other calls) |
|---|---|---|
| Weapon | you fire a missile or release a bomb; a salvo is one call | "Viper one one, Magic, copy, rifle, two." |
| Splash | your weapon is gone and so is its target | "Viper one one, Magic, splash one." |
| SAM | you come inside the anti-air reach of a known hostile vehicle or ship; once per site until you leave | "Viper one one, Magic, SAM, bullseye two seven zero, fifteen, threatening." |
| Ground picture | with the regular picture, if switched on | "Ground picture, two groups. Group one, ..." (the three nearest) |

The word follows the weapon: `magnum` anti-radiation seeker, `fox one` / `two` / `three` air-to-air (semi-active radar, heat, active radar), `bruiser` air-to-surface at a ship, `pickle` bomb, `rifle` any other missile. Guns are not called.

Data, read from the game code (build `11f64f2adfb3`), not yet seen in flight:

- Own missiles are in `factionUnits`, which the mod already reads. `Missile.ownerID` says they are yours, `Missile.targetID` what they go for.
- `Missile.GetWeaponInfo()` gives the bomb flags and what the weapon is good against; `GetSeekerType()` gives `IR`, `ARH`, `SARH`, `ARAD` or `Optical`.
- `Unit.GetMaxRangeAntiAir()` gives a vehicle's or ship's anti-air reach.

Build in this order, each step tried before the next:

1. Mod: send `weapon` and `target` on your own missiles, `reach` on hostile vehicles and ships. Record a flight with a few releases and a SAM site, and check that bombs and missiles appear and what the reach values are.
2. Weapon and splash calls.
3. SAM calls. Short-range guns may need leaving out; step 1 shows it.
4. Ground picture.

Each has its own switch in the settings; ground picture starts off. Nothing is said about a target your map does not show, and a miss stays silent: the game does not tell the map why a weapon ended. A target someone else destroys while your weapon is on it still gets your splash.

## Start with the game

`start.sh` (on Windows `start.bat`, not tested) as a Steam launch option starts nothing until the mod asks. The mod's **Start scope** button (AWACS row under **Mods** in the main menu or the settings screen, also from the pause menu, `mod/ModsHub.cs`) writes `BepInEx/config/NuclearOptionAwacs.start`; the script, which looks every second while the game runs, then starts the voice service, the scope page and the token. The mod cannot start them itself: under Proton it runs inside Wine. The line says `tab`, or `raise` while a browser is listening to the stream, so that no second scope opens. Once per game the mod writes `voice` without a click, when a scope tab left open from the last game has connected (with the token, as any page): the script then starts only the voice service and raises nothing. A closed tab closes its connection, which the mod notices at once. Without the script everything can still be started by hand.

## Check-in

Built 2026-12-27, not yet tried in flight. On spawning on the ground: "Magic, Viper one one, radio check." / "loud and clear." Above 15 m over ground: "checking in, airborne, angels ..." / "radar contact, bullseye ...", then the picture. Your side is spoken by a second voice. Switches: "Check-in" and "My side of the radio".

Until the check-in the controller says nothing else, missile warnings included. A missile warning names the guidance from the warning receiver: heat seeker, active radar, semi active radar, anti radar, optical or laser guided.

Tower (switch "Tower and handoffs"), at your side's airbases within 10 nm, in a third voice: "ready for taxi" / "taxi to runway" on spawning; "cleared for takeoff" once lined up; "airborne, contact Magic" before the check-in. Gear down after it was up: "returning to base" / "contact Tower", "gear down, full stop" / "cleared to land", and "welcome back" on touchdown. Aircraft with fixed skids get no landing calls.

## Your reports

Built 2026-12-27, not yet tried in flight. Your line in your voice, then the controller's answer; each has a switch.

| Report | When |
|---|---|
| bingo | airborne, fuel at or below the set share (default 25 %) |
| winchester | the last missile, bomb or rocket is gone; guns do not count |
| mayday | you ejected, also with the bullseye off |
| mud | a surface radar targets you, with its bearing only; again after a quiet minute |
| singer | a radar-guided missile from the surface is in your warning list |

## Phone and tablet

Planned 2026-12-28, steps 1 to 4 built. The scope opens in the browser of a phone or tablet in the same home network: scan a QR code, nothing to install. View only.

### Design

- A **share service** inside the voice service's process (`voice/share.py`, started by `serve.py`), so the start scripts stay as they are. It reads the mod's stream as one client on `127.0.0.1:42680` and passes it to up to 4 devices.
- **The mod does not change** and keeps listening on the PC only. A network server inside the game process was rejected.
- **The voice stays on the PC.** A device shows the scope without the Controller panel, so no call is heard twice.
- **Off unless switched on**: "Share with phones" on the PC scope, under Display. It shows the address and the QR code. Switching it off closes the port and every connection.

### Security

It puts a server on the home network, so it gets `security-review` and a security audit before merging.

- Its own port (42682) and its own random pairing token, new each time sharing is switched on. The mod's token never leaves the PC.
- The token is in the address after `#`, which browsers do not send with the page request. The page then asks for the stream with it. No request is logged.
- Serves exactly two things: the built page and the stream. Never `token.js` or any other file.
- Answers private network addresses only, and checks `Host` against the PC's own addresses (DNS rebinding).
- View only: no request changes anything. Switching sharing on and asking for the QR code go through the voice service on `127.0.0.1` with the mod's token, as speech does.
- Limits on request size, time and clients, as in the other two servers.
- Plain HTTP: anyone on the same network who listens can read the pairing token. Fine at home, not on shared Wi-Fi; the switch says so.

### Steps

Each ends with something you can try. Steps 1 to 4 are built (2026-12-28).

1. **Serve and relay.** `share.py`, and the page takes its stream from where it was served when it did not come from disk. Try: open the address on a tablet and watch a recording or a flight. Tests: the server answers only the right token, host and path (`--check`, with a stand-in for the mod).
2. **Switch and QR code** on the PC scope. The QR code is drawn by the service (`segno`, a small pure Python package: a QR encoder is not worth writing). Try: scan and connect.
3. **Small screens.** On a phone the scope fills the screen and the panels open from a button; pinch zooms, touch targets grow. Try in both orientations, light and dark.
4. **Same picture.** Send the PC's bullseye to the devices, so their ranges match what the voice says.
5. **Docs**: README (setup, firewall port, Windows asks once to allow it), and both design systems for new components.

### Left out

Voice on the device, control from the device, access from outside the home network, HTTPS (so the phone may dim or lock its screen: set that on the device).

### Open

- Whether a phone is big enough to be useful: try Sunshine and Moonlight first, which needs no code.

## Voice

Runs on the CPU, so the game keeps the GPU (this PC: RX 7900, 32 threads). The scope page plays the sound, after one click to allow audio.

Pick the model by ear, not from spec sheets:

| Candidate | For | Against |
|---|---|---|
| Kokoro-82M (Apache-2.0) | small and fast; female `af_heart` rated A | best male voices only rated C+ |
| Pocket TTS (MIT) | about 6x real time on 2 cores of a laptop CPU, voice cloning from a WAV | naturalness for this use unknown |
| Chatterbox Nano / Turbo (MIT) | cloning from a 10 s clip; Nano 3x real time on 8 cores | retired, no more updates; watermarks its output |
| Qwen3-TTS (Apache-2.0) | cloning, 10 languages | speed on this PC unknown, probably wants the GPU |

- Bake-off: the same 15 calls, male and female, with and without the radio effect. You choose. Measure time to first sound while the game runs; target under 1 s for `THREAT`.
- Radio effect (band-pass, compression, squelch click) in Web Audio, switchable.
- Background sounds while the controller transmits, each with its own volume: radio static, cabin noise, crew chatter, squelch clicks. Tried out in `voice/page.html`; the app takes them over with the voice.
- Crew chatter is a room of other controllers (`src/room.ts`): made-up calls, quiet and muffled, none about the enemy or to your callsign, so it tells nothing the map does not show.
- 2026-12-27: all eight tested voices (Kokoro and Pocket TTS) are liked and kept for now. The app starts with Pocket TTS only (`voice/serve.py`, port 42681); the others stay in the voice test.
- A quicker, tighter delivery on `THREAT` comes from a second reference clip, where the model supports cloning.
- Reference clips: only your own recordings or clips licensed for this. No clone of a real person without consent.

## Existing mods

| Mod | What it has | Gap |
|---|---|---|
| [NOTacMap](https://github.com/Big-LouDE/NOTacMap) (MIT) | read-only second-screen map, server-sent events, checked with game 0.35.4 | no AWACS scope or voice mentioned; no general "detected only" rule documented |
| [NOXMFD](https://github.com/roke77/NOXMFD) (MIT) | cockpit displays in a browser, needs 0.35 or later | patches some game methods; no voice |

Both are good reading for how to get the data. Code taken from them keeps their license notice. Pick a port they do not use.

## Steps

Each step ends with something you can try.

1. **Spike (go / no-go).** First check the game's and servers' rules on mods. Install BepInEx (Proton launch option `WINEDLLOVERRIDES="winhttp=n,b" %command%`). A test mod dumps your faction's tracks once a second and saves the map picture once. Done when the list and the picture match the in-game map in single player and on a server as a client. Stop if it cannot.
   - 2026-12-27, single player: the logged positions and the saved map picture (4096 px, 81.92 km square, greyscale, so the scope tints it) match the in-game map. Open: hostile aircraft, missiles, jamming, radar off, client on a server.
2. **Voice bake-off** (independent of step 1). Done when you picked the model, one male and one female voice.
3. **Data stream and recorder.** The mod streams snapshots, which include your current targets (`THREAT` needs them), mission time, `observed`, age and jamming; the scope records and replays them, so all later work runs without the game.
4. **Scope.** In-game map background, symbols, data blocks, bullseye, hook, track list, settings.
5. **Call engine.** Grouping, BRAA, aspect, the call table and queue, text only, tested with `node --test` on recorded snapshots.
6. **Voice.** Connect the voice service, radio effect, male/female switch.
7. **Polish.** Fly with it, tune thresholds and how often it talks. Write `README.md`, add `projects/nuclear-option-awacs.md` to AgentHome.

## Rules

- Read only: the mod sends no commands to the game.
- Never commit game files, game DLLs, decompiled code, the token or voice model weights.
- Installed game: `~/.local/share/Steam/steamapps/common/Nuclear Option`, build `11f64f2adfb3`, Unity with Mono, networking with Mirage.

## Mod rules

Read 2026-12-28 in the [EULA](https://store.steampowered.com/eula/2168680_eula_0) (last updated 2026-12-15). Not legal advice.

| Rule | Where this mod stands |
|---|---|
| 5.1: mods are allowed if free, needing an owned copy of the game, and shipping no game assets, DLLs or decompiled code | met |
| 5.2: show the given disclaimer prominently | in `README.md` |
| 5.2: no unfair advantage in multiplayer | open: it shows only what your side knows, but calls it out, with missile warnings and air-defence ranges |
| 4.1: no memory injection or unauthorised third-party programs that manipulate game memory or alter gameplay in multiplayer | open: BepInEx loads the mod into the game and it patches a few methods (view held under the wheel, an input action) |
| 4.1: local telemetry tools "via supported interfaces" are fine | open: "supported interfaces" is not defined, and BepInEx is not named anywhere |
| 9: violations can cost access to online play | single player is not affected |

Shockfront publishes no rule on client mods beyond this (EULA, their GitHub server guide and two Steam threads read; Steam news and Discord not read). Its server guide asks `ModdedServer` to be set for server-side mods only. Server owners may have rules of their own. Ask Shockfront before recommending the mod for multiplayer.

## Open

- Whether Shockfront allows this mod in multiplayer (see Mod rules): asked, no answer yet. The README recommends single player only until then.
- In flight 2026-12-28: the wheel, say again, the cockpit text and its place under the capacitor bar work. Not yet tried: the field vector home names, the tower calls for vertical lifters.
