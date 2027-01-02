<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/brand/wordmark-dark.svg" />
    <img src="docs/brand/wordmark-light.svg" alt="AWACS" height="88" />
  </picture>
</p>

<p align="center"><strong>A radar scope and a talking air controller for Nuclear Option.</strong><br/>
On your second screen, showing and calling only what your own in-game map shows.</p>

---

> **Disclaimer:** This project has been developed using AI.

For [Nuclear Option](https://store.steampowered.com/app/2168680/) on Linux and Windows. `PLAN.md` has the design.

> [!WARNING]
> **Use this mod in single player only.** The game's [license agreement](https://store.steampowered.com/eula/2168680_eula_0) forbids mods that change the game's memory or give an unfair advantage in multiplayer, and nobody has ruled on where this one stands. Using it online may cost you access to multiplayer.

An unofficial fan mod, not affiliated with or endorsed by Shockfront Studios Pty Ltd. Nuclear Option and its assets are © and ™ Shockfront Studios Pty Ltd.

![The AWACS scope: range rings around your aircraft, two hostile fighters as a group, an incoming missile and the track list](docs/scope.webp)

*A demo flight, shown without the game's map behind it.*

## Works well with

[Flight Plan Manager](https://github.com/stevenzieske/NuclearOption-FlightPlan) plans flights and air drops on the in-game map. With both installed, a loadmaster in a voice of their own [talks you through the drop](#what-you-hear) on the intercom, on top of the drop cues and loadmaster text in your cockpit, and both mods are listed in one **Mods** window. Each works alone. The spoken calls are not tried in flight yet.

## Screenshots

![The cockpit with the AWACS wheel open on the right and a picture call as text under the flare and weapon boxes](docs/cockpit.webp)

![The AWACS settings in the game, with the Voice tab open](docs/settings.webp)

![The dialog with the QR code for a phone or tablet, here with code and address made unreadable](docs/phone.webp)

## Linux and Windows

Linux is where this is built and flown (CachyOS with KDE Plasma and Firefox, the game through Proton). **Windows is supported in the code but is not tested**: nobody has run it there yet.

## Requirements

| Tool | For |
|---|---|
| [BepInEx 5](https://github.com/BepInEx/BepInEx/releases) (the Windows x64 build, on Linux too) | loading the mod |
| [.NET SDK](https://dotnet.microsoft.com/download) | building the mod; not needed with the download |
| [Node.js](https://nodejs.org) 26 or newer and [pnpm](https://pnpm.io/installation) | building the scope, not needed with the download; on Windows also the start script (Node only) |
| [uv](https://docs.astral.sh/uv/) | the voice service |
| [ffmpeg](https://ffmpeg.org/download.html), with `ffplay` | the controller's voice |
| Firefox | the scope; other browsers are not tested |

On Windows, `uv`, `node`, `ffmpeg` and `ffplay` must be on the `PATH`.

## Setup

`<game>` is the game folder. In Steam: right-click the game, **Manage → Browse local files**.

### 1. Install BepInEx

Unpack BepInEx 5 into `<game>`, so that `winhttp.dll` lies next to `NuclearOption.exe`. The mod is built against it, so this comes first.

### 2. Get the mod and the scope

Take the download or build from source.

**Download:** each [release](https://github.com/stevenzieske/NuclearOption-AWACS/releases) has a `NuclearOption-AWACS-<version>.zip` with the mod and the scope already built. Unpack it where it may stay, and copy `NuclearOptionAwacs.dll` from it into `<game>/BepInEx/plugins/`. Create the folder if it is missing. Then go on with step 3.

**Source:**

```bash
git clone https://github.com/stevenzieske/NuclearOption-AWACS.git
cd NuclearOption-AWACS
pnpm install
pnpm build
dotnet build -c Release mod
cd voice
uv sync
```

The build looks for the game in Steam's default folder. For a game in another library add `-p:GameDir="<game>"` to the `dotnet build` line.

Then copy `mod/bin/Release/netstandard2.1/NuclearOptionAwacs.dll` into `<game>/BepInEx/plugins/`. Create the folder if it is missing.

### 3. Set the Steam launch option

In Steam, right-click the game, then **Properties → General → Launch options**, and enter the line for your system, with the folder you unpacked or cloned.

Linux:

```text
WINEDLLOVERRIDES="winhttp=n,b" /path/to/NuclearOption-AWACS/start.sh %command%
```

Windows:

```text
"C:\path\to\NuclearOption-AWACS\start.bat" %command%
```

`WINEDLLOVERRIDES` lets Proton load BepInEx; Windows does not need it.

The script waits, as long as the game runs, for **Start scope** under **Mods** in the game's main menu or settings. Without that click it starts only the voice service, and only when a scope tab is still open from before.

### 4. Start it

1. Start the game and press **Mods** in the main menu, below **Workshop** (or in the settings, below **Tacview**, also from the pause menu of a mission), then **Start scope** in the AWACS row. The start script then writes the token to `dist/token.js`, starts the voice service and opens the scope, which connects by itself. The voice service downloads its model on its first run, which needs the internet once and takes a while.
2. Put the browser on your second screen.
3. Press **Start voice** on the scope.
4. To skip that click from now on, let this one page play sound. In Firefox: click the permissions icon left of the address and set **Autoplay** to **Allow Audio and Video**. Your general autoplay setting can stay as it is.

The button says **Starting** after a click and **Connected** while a scope tab is open, greyed out once you have pressed it. You can leave the tab open when you close the game: it says it is waiting, connects to the next game by itself within a few seconds, and the mod then starts the voice service for it without a click and without bringing the browser to the front. If you had the voice on, it stays on. The **On/Off** button beside it switches the whole mod off from the next game start. If it says **No start script**, the launch option from step 3 is missing or points elsewhere.

A scope tab that is still connected is used again instead of opening a second one. After an update or a new build, the open tab reloads itself within a few seconds, unless a game, a recording or its replay is running. On Linux, with Firefox as the default browser, a new scope is a tab, and on KDE Plasma its window comes to the front, over the running game. On Windows it opens in the default browser, and a console window stays open while the game runs. The voice service stops with the game.

## Phone or tablet

Tick **Share with phones** under Display on the scope and scan the QR code with a device in the same network; the **QR code** button shows it again. The device gets only the map and the contacts, so your settings and callsign stay on the computer. It shows a view-only scope with the bullseye you set on the computer; the voice stays on the computer. On a phone the scope fills the screen: pinch to zoom, drag to move, tap a track for its details, and the tabs at the bottom switch to the track list and the display settings. A new code is made each time sharing is switched on, and sharing ends with the game.

If the page does not load, your firewall blocks TCP port 42682. With `ufw`, allow your own network, for example `sudo ufw allow from 192.168.1.0/24 to any port 42682 proto tcp`. Windows asks once whether to allow Python. The connection is plain HTTP, so use it in your own network only.

## Using the scope

- Click a track to hook it, drag to pan, scroll to zoom.
- **Record** saves the session to a `.jsonl` file that **Open recording** plays back without the game.
- The scope keeps trying until the game is there, so nothing needs reloading. It says whether it waits for the game, the voice service, or a click before the browser lets it play sound.
- While the game runs, closing the tab asks you to confirm (Firefox asks only if you have clicked in the scope once).
- If you closed it anyway, press **Ctrl+Shift+T**, or open `dist/index.html` again. It connects by itself, and the voice comes back with sunrise.
- If you open a second scope, the newer one takes over the voice.

## The controller's voice

The scope speaks through a small service on your computer (Pocket TTS, on the CPU). A call takes about a quarter of its length to start.

### What you hear

| Calls | When |
|---|---|
| Sunrise, sunset | the controller comes on; you stop the voice, close the scope or the mission ends |
| Radio check, check-in | you spawn; you take off |
| Tower and handoffs | taxi, takeoff and landing at your side's airbases; the landing calls only on an approach (low, near and lined up with a runway). Helicopters and other vertical lifters have their own, see below |
| Picture | after the check-in, then regularly |
| New and pop-up group, faded | a hostile group appears or is lost |
| Tripwire | a hostile group crosses the distance you set; off until ticked |
| Threat, merged | a hostile group comes close |
| Missile | one is coming at you, with how it guides (heat seeker, active radar and so on) |
| Weapon release, splash | you shoot; your target goes down |
| SAM | you come within reach of an air defence |
| Ground picture | with the picture, off until ticked |

With the [Flight Plan Manager](https://github.com/stevenzieske/NuclearOption-FlightPlan) mod, a loadmaster in a voice of their own calls your air drops on the intercom: "one minute", "open the ramp", "ten seconds", "green light" or "no drop", "load clear". With a current Flight Plan Manager the calls come only while you are on a run at the point, and a late run hears how many seconds are left. On an automatic drop it says "ramp opening" and "dropping, hold it steady", or "drop cancelled" and why. It counts a stick out ("two away"), says "ramp closed" after an automatic drop, and once the load is down where: "load down, on target" or "load down, 600 feet short" (metres with *Metric units in calls*). Switch it with *Loadmaster* in the settings. Not tried in flight yet.

You report these yourself, and the controller answers:

| Report | When |
|---|---|
| Bingo | fuel is down to 25 %, or what you set |
| Winchester | your last missile, bomb or rocket is gone |
| Mud | an enemy ground radar targets you |
| Singer | a radar-guided missile is launched at you from the surface |
| Mayday | you eject in the air (ejecting once landed ends the sortie quietly) |

### Asking the controller

| In the wheel | Answer |
|---|---|
| Bogey dope | the nearest hostile group from you |
| Declare | your selected target (up to three): whose, what type, where, heading and speed, and for a ground target at an air defence how far to stay away; while jammed only whose and what |
| Picture | the overview of the hostile groups |
| Vector home | bearing and distance to the nearest field your aircraft can land at |
| Say again | the controller's last line once more |

Start the voice first. There is no answer before your check-in.

### The wheel in the game

In the game's **Settings → Controls → Open Control Bindings Menu**, bind a key or button to the **AWACS menu** line. Hold it, point with the mouse or stick at an entry and let go. A short tap keeps the wheel open; press again to choose. It stays open while you switch settings; **Close** at the top of the first ring, or **Back** on the others, leads out.

| Ring | Entries |
|---|---|
| Main | Close, Bogey dope, Declare, Picture, Vector home, Say again, Voice, Calls, Scope |
| Voice | voice on or off, female or male, louder, quieter, urgent delivery, vary the small talk |
| Calls | picture, threat and merged, tripwire, SAM, check-in, tower, ground picture, and the loadmaster's spoken calls with the Flight Plan Manager mod installed |
| Scope | zoom in and out, centre on me, bullseye, cockpit text |

The last picture call also stands as text in the HUD, top right under the weapon and flare boxes, while the voice is on; it goes 20 seconds after the voice has finished. **Cockpit text** in the settings picks other calls to be shown the same way. Voice on or off, zoom, centre and bullseye need the scope page open and connected; the other switches are the mod's own and always work. After the page was loaded anew, the voice may need one click on it; the page says so then. The same box shows the scope page's status messages, such as "No voice: is the voice service running?", above the call. It says "Scope not connected" once a scope that reported in this game session has stopped. The text can be turned off in the wheel; the box then shows only the status, and only while the wheel is open. With the wheel open it also says so when no scope has connected yet.

The game saves the binding with your other ones. If you choose **Replace** for a key that is already taken, the game's own binding is removed and stays removed without the mod. **Restore defaults** clears the AWACS menu binding, and a game update could too; bind it again then.

Once your aircraft is lost (destroyed, pilot dead or ejected), the cockpit text and the wheel are gone until you fly a new one. The scope page, the settings under **Mods** and the voice carry on.

### How it behaves

- It says only what the scope shows.
- Until your check-in the controller says nothing but sunrise and sunset, missile warnings included.
- Calls are queued and never talk over each other; a missile or threat cuts off a lesser one.
- While the game is paused the voice stops, and continues afterwards.
- With **Bullseye** unticked it says nothing until you are spawned.
- Lowering the gear on an approach to your base tells the tower you are coming home.
- In a helicopter or another vertical lifter, the tower clears you to lift where you stand, without taxi or runway. Coming home, it answers when you have been more than 2 nm away and are back within 1 nm of your field, under 150 m and slower than about 100 knots.
- A call that waited too long for its turn is left unsaid.
- You and the tower have voices of their own.
- Behind the controller you hear a room of six other controllers, quiet and muffled, each with a voice, pace and distance of their own. What they say is made up and says nothing about the enemy. *Crew chatter* sets how loud they are; 0 switches them off.

### The other controllers

The voice service makes their 48 lines one at a time while the voice is on, about a second of processor time each with a pause of 3 s in between, and never while a call is being made. They are kept in `voice/cache/` (about 7 MB), so this happens once; delete the folder to have them made again. Until six lines are ready the room stays silent. Their six voices are about 36 MB more to download on the first run, which needs the internet.

### Settings

The controller's settings are in the game: press **Mods** in the main menu or the settings screen (also from the pause menu), then the gear in the AWACS row. Resting the mouse on a setting says what it does; hold `-` or `+` to keep stepping. They work with the mod switched off too, and are kept in `BepInEx/config/de.stevenzieske.nuclearoption.awacs.cfg`.

| Tab | Settings |
|---|---|
| Voice | voice, with **Play** to try it (needs the scope open), your callsign and the controller's, small talk, urgent delivery, metric calls, volume and background sounds |
| Calls | a switch for every type of call, the ground picture and the tripwire |
| Limits | how often the picture is repeated, bingo fuel, threat, merged and tripwire distances |
| Cockpit text | the text box itself, and which calls stand in it |

Settings you once made on the scope page are taken over the first time it connects, except where you already changed one in the game. Update the mod and the scope together: with an older mod the scope goes on with the last settings it had.

**Metric units in calls** says distances in kilometres, altitudes in metres ("altitude three thousand", "low, three hundred metres") and speed in km/h, for a metric HUD. It is separate from the scope's **Metric units** under Display. The distances you set and the background chatter stay in nautical miles and feet. Not tried in flight yet.

## Without the start script

On Linux the launch option is then `WINEDLLOVERRIDES="winhttp=n,b" %command%`; on Windows it stays empty. **Start scope** in the main menu only works with the script.

1. Start the game, then run `uv run python serve.py` in the `voice` folder.
2. Open `dist/index.html`.
3. Paste the content of `<game>/BepInEx/config/NuclearOptionAwacs.token.txt` into the token field and press **Connect**.

For a game in another Steam library, set `AWACS_TOKEN_FILE` to the path of that token file. The voice service started by hand looks in Steam's default folder; the start scripts find the game by themselves.

## Good to know

- The mod listens on `127.0.0.1:42680`, the voice service on `127.0.0.1:42681`. Both serve only your computer, and the mod only reads from the game.
- The browser keeps the token for every page opened from disk, and any HTML file on this computer could load `dist/token.js`. Don't share the `dist` folder.
- After `git pull`, run `pnpm build` and `dotnet build -c Release mod` again and copy the mod once more.
- Errors are in `<game>/BepInEx/LogOutput.log`. A game update can break the mod.

## Develop

```bash
pnpm typecheck
pnpm test                              # the start script tests are skipped on Windows
pnpm build
dotnet run --project test/mod-server   # the mod's server and settings, without running the game
python3 voice/serve.py --check         # the voice server, without the model
```

## Voice test

Picks the controller's voices by ear. `uv sync` and the models are about 1 GB of downloads; it runs on the CPU.

```bash
cd voice && uv sync && uv run python bakeoff.py
uv run --project qwen python bakeoff.py qwen    # adds Qwen3-TTS: another 4.5 GB
```

Then open `voice/out/listen.html`. Threat and missile calls are delivered urgently, new-group and merged calls with more energy, and no two lines quite alike (needs `ffmpeg`). The page has a volume slider for each background sound: radio static, cabin noise, crew chatter and squelch clicks. They are generated in the page. `python3 voice/bakeoff.py --check` checks the harness without any download.

## Uninstall

Delete `<game>/BepInEx/plugins/NuclearOptionAwacs.dll` and remove the launch option. To remove BepInEx too, if no other mod uses it, delete `BepInEx/`, `winhttp.dll`, `doorstop_config.ini`, `.doorstop_version` and `changelog.txt` from the game folder.

## Making the download

`python3 scripts/package.py` builds the mod and the scope and writes `release/NuclearOption-AWACS-<version>.zip`, with the version from `package.json`. It runs on a computer with the game installed, because the mod is built against it. Attach the zip to the GitHub release.

## License

GPL-3.0, see `LICENSE`. The Plus Jakarta Sans fonts in `src/ds` are under the SIL Open Font License (`src/ds/OFL-LICENSE.txt`).
