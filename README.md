# Nuclear Option AWACS

A live AWACS scope for [Nuclear Option](https://store.steampowered.com/app/2168680/) on a second screen. It shows only what your in-game map shows. `PLAN.md` has the design; a spoken controller calls out what it shows.

This is an unofficial community modification, not affiliated with or endorsed by Shockfront Studios.

![The AWACS scope: range rings around your aircraft, two hostile fighters as a group, an incoming missile and the track list](docs/scope.webp)

*A demo flight, shown without the game's map behind it.*

## Install the mod

1. Unpack BepInEx 5 (Windows x64) into the game folder.
2. On Linux, set the game's Steam launch option to `WINEDLLOVERRIDES="winhttp=n,b" %command%`.
3. `dotnet build -c Release mod`
4. Copy `mod/bin/Release/netstandard2.1/NuclearOptionAwacs.dll` to `<game>/BepInEx/plugins/`.

## Open the scope

1. `pnpm install && pnpm build`
2. Open `dist/index.html` in a browser on the second screen.
3. Start the game once, then paste the content of `<game>/BepInEx/config/NuclearOptionAwacs.token.txt` into the token field and press **Connect**.

Click a track to hook it, drag to pan, scroll to zoom. **Record** saves the session to a `.jsonl` file that **Open recording** plays back without the game.

The mod listens on `127.0.0.1:42680` only, reads the game and sends it nothing. The browser keeps the token for every page opened from disk, so another local HTML file could read your scope's data. Errors are in `<game>/BepInEx/LogOutput.log`; a game update can break it.

## Start it with the game

One setup, then the scope, the token and the voice come with the game.

1. Build the page (`pnpm build`) and the voice service's environment (`cd voice && uv sync`).
2. In Steam, right-click the game, then **Properties → General → Launch options**, and enter this, with the folder you cloned this repository into (it replaces the launch option from the mod's installation):

   ```
   WINEDLLOVERRIDES="winhttp=n,b" /path/to/NuclearOption-AWACS/start.sh %command%
   ```

3. Start the game. The scope opens in the browser; have the browser on the second screen. The very first game start creates the token, so the scope gets it by itself from the second start on.
4. Let this one page play sound, so the voice needs no click. In Firefox: with the scope open, click the permissions icon left of the address, and set **Autoplay** to **Allow Audio and Video**. Your general autoplay setting can stay as it is. Press **Start voice** once; from then on it comes on by itself.

What `start.sh` does: it starts the voice service (and stops it when the game ends), writes the token to `dist/token.js`, and opens the scope. With Firefox as the default browser it opens a tab in the window you used last, and on KDE Plasma brings that window to the front. Drag the tab to a window on the second screen if you want it there. Any HTML file opened from this computer could load `dist/token.js`, so don't share the `dist` folder.

The scope keeps trying until the game is there, so nothing needs reloading. While the game runs, closing the tab asks you to confirm (Firefox asks only if you have clicked in the scope once). If you closed it anyway, press **Ctrl+Shift+T** to bring it back, or open `dist/index.html` again: it connects by itself, and the voice comes back with sunrise. When you close or reload the scope while the controller is on station, the voice service itself says sunset (needs `ffplay`, part of `ffmpeg`). If you open a second scope, the newer one takes over the voice.

## The controller's voice

The scope speaks through a small service on this computer (Pocket TTS, on the CPU; needs `ffmpeg`).

```bash
cd voice && uv sync && uv run python serve.py
```

Then press **Start voice** on the scope. The controller calls the picture, new and pop-up groups, threats, merges, faded groups and missiles; when you attack it acknowledges your weapons, calls a splash and warns of air defences, and can add a ground picture (off until ticked). Calls are queued and never talk over each other; a missile or threat cuts off a lesser one. **Settings** picks the voice (with **Play** to try it), volume, background sounds, callsigns, urgent delivery, which calls are made and how often the picture is repeated. It says only what the scope shows. While the game is paused the voice stops, and continues afterwards. With **Bullseye** unticked it says nothing until you are spawned. Spawning gets a radio check and taking off a check-in; until then the controller says nothing else, missile warnings included. A missile warning names how the missile guides (heat seeker, active radar and so on). A tower clears you to taxi, take off and land at your side's airbases and hands you over; it takes lowering the gear as the sign that you are coming home. Your side is spoken in a second voice, the tower in a third; each can be switched off. The controller says sunrise when it comes on and sunset when you stop the voice or the mission ends. You also report bingo fuel (25 % unless set otherwise), winchester, mud and singer, and mayday after ejecting in the air (not once landed, which ends the sortie). A call takes about a quarter of its length to start.

## Develop

```bash
pnpm typecheck
pnpm test
pnpm build
dotnet run --project test/mod-server   # the mod's server, without the game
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

Delete `BepInEx/`, `winhttp.dll`, `doorstop_config.ini`, `.doorstop_version` and `changelog.txt` from the game folder and remove the launch option.

## License

GPL-3.0, see `LICENSE`. The Plus Jakarta Sans fonts in `src/ds` are under the SIL Open Font License (`src/ds/OFL-LICENSE.txt`).
