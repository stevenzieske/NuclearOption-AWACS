# Changelog

All notable changes to this project. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org).

## Unreleased

## [0.3.0] - 2027-01-02

### Changed

- The background chatter is now a room of six other controllers saying calls of their own, each with a voice, pace and distance of their own, instead of your last call muffled and repeated. It is heard behind the controller only, not behind your own or the tower's transmissions. The voice service makes the lines in the background and keeps them in `voice/cache/`; the six voices are downloaded once (about 36 MB). Restart the voice service after updating.
- The **AWACS** main menu button is now a row in a **Mods** window, shared with my other Nuclear Option mods, with an on/off switch for the mod. **Mods** is also on the settings screen, including from the pause menu of a mission, so the scope can be started in flight.
- The controller's settings moved from the scope page into the game: the gear in the AWACS row under **Mods**. What you had set on the page is taken over the first time it connects. They are kept in the mod's config, and the wheel's switches for them work without the scope. Update the mod and the scope together.

### Added

- Once your aircraft is lost (destroyed, pilot dead or ejected), the mod hides the cockpit text and the AWACS wheel until you fly a new one. The scope page and the **Mods** windows stay.
- *Metric units in calls* in the settings: distances in kilometres, altitudes in metres and speed in km/h, spoken and in the cockpit text. It is separate from the scope's *Metric units*, and off by default. The background chatter stays in nautical miles and feet, and so do the distances you set.
- The cockpit text box also shows the scope's status messages, such as "No voice: is the voice service running?", and "Scope not connected" after a connected scope stopped reporting. While the wheel is open it shows them even with the cockpit text off; the middle of the wheel names the entry only.
- A loadmaster calls your air drops from the Flight Plan Manager mod: one minute, open the ramp, ten seconds, green light or no drop, load clear. A run joined late is called with the seconds left. Switch: *Loadmaster* in the settings, and in the wheel under *Calls* while that mod is installed.
- On an automatic drop of the Flight Plan Manager mod the loadmaster says "ramp opening" and "dropping, hold it steady" instead of asking you, or "drop cancelled" with the reason.
- With a current Flight Plan Manager the loadmaster counts a stick out ("two away"), says "ramp closed" after an automatic drop, and where the load came down: "load down, on target", or how far short, long, left or right, in the units of the calls.

### Fixed

- A scope tab left open while the game restarts works again by itself. The mod starts its voice service without a click on **Start scope**, and the page drops the closed game's picture, so the controller checks in anew instead of taking the next mission for the old one. Closing the game while paused no longer leaves the voice on hold. Update the mod, the scope and the scripts together.
- The page says what it waits for: the game, the voice service, or a click before the browser lets it play sound. Any click on the page then starts the voice.

### Security

- The start script can now start the voice service without a click, once per game and only when a page with the token is connected to the mod. Token, Origin and Host checks are unchanged.
- Phones get only the map and the contacts from the share service. Anything else the mod sends, such as the settings with your callsign, stays on the computer.

## [0.2.0] - 2026-12-30

### Added

- An **AWACS** button in the game's main menu that starts the voice service and the scope, and shows whether it is starting or connected.

### Fixed

- In the main menu before the first mission the scope said it was waiting for the game. It now connects at once.

### Changed

- Nothing starts with the game any more: the start script waits for the menu button. The launch option stays the same. Update the mod and the scripts together.
- README: a disclaimer says that this project has been developed using AI.

## [0.1.0] - 2026-12-28

The first release.

### Added

#### Mod and connection

- A BepInEx mod that streams what your in-game map shows, map picture included, to the scope. It only reads from the game.
- Both the mod and the voice service serve your computer only; reading the game's data needs a token.
- A release zip with the mod and the scope already built, made by `scripts/package.py`.

#### Radar scope

- NATO symbology over the game's map: your aircraft, contacts, groups, velocity leaders, range rings, a bullseye and jamming.
- A track list, and a readout of the track you click. Drag to pan, scroll to zoom, ranges from 5 to 80 nm, centre on your aircraft.
- Display settings: data blocks, groups, range rings, neutrals, ground units, buildings, metric units, map brightness and the length of the velocity leaders.
- The bullseye can be moved and is kept per map. Switched off, positions are given from your own aircraft, with the bullseye as fallback while you are not spawned.
- Panels on both sides of the map that need no scrolling, a light and a dark theme, and a note while the game is paused.
- Record a flight and play it back without the game.
- The scope waits for the game and connects by itself, and asks before you close it while the game runs.
- An open scope tab reloads itself once the page has been updated or rebuilt, between games.

#### Controller voice

- A local model (Pocket TTS) speaks in a male or female voice through a radio effect, with adjustable static, cabin noise, crew chatter and squelch clicks. You and the tower have voices of their own.
- Calls about the air picture: picture (repeated at a random interval you set), new and pop-up group, faded, threat, merged and tripwire (off by default).
- Warnings and weapons: incoming missile with how it guides, weapon release, splash, air defences in reach, and ground groups (off by default).
- Your own radio traffic: radio check, check-in, tower calls with handoffs (with their own wording for helicopters and other vertical lifters), and bingo, winchester, mayday, mud and singer reports, with the controller's answers.
- You can ask for bogey dope, declare (type, position, heading and speed of your selected target, and how far to stay from its air defences) and picture, with the wheel in the game.
- A wheel in the game, on a button you set there, to ask for calls and change the voice, calls and scope; and calls as text under the HUD's weapon boxes: the picture, and any other call chosen in the settings. Bearings are shown as figures.
- Vector home, the way to the nearest field your aircraft can land at, and say again, the controller's last line once more.
- Sunrise when the controller comes on station and sunset when it leaves.
- Until you check in, the controller says nothing but sunrise and sunset.
- Calls are queued and never talk over each other; urgent ones cut off lesser ones and sound more urgent. One that waited too long is left unsaid.
- The voice says only what the scope shows, pauses with the game, and stays silent while the bullseye is off and you are not spawned.
- Check-in, tower and reply lines are worded differently from call to call, with greetings by your clock.

#### Controller settings

- Voice with a button to try it, volume, background sounds, callsigns, urgent delivery, varied small talk, picture interval, bingo fuel, and a switch for every type of call.
- Threat, merged and tripwire distances (15, 3 and 40 nm unless changed).
- A short explanation of each setting when the mouse rests on it.

#### Phone and tablet

- A view-only scope in your home network, switched on from the scope and opened by QR code, with your bullseye, a phone layout and pinch zoom.

#### Setup and tools

- A start script for Linux that runs the voice service with the game and opens the scope, and one for Windows (not tested). A scope tab that is still open is used again.
- A voice test page to compare voices and models by ear.
