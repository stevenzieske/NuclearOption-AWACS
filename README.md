# Nuclear Option AWACS

A live AWACS scope and spoken controller for [Nuclear Option](https://store.steampowered.com/app/2168680/). `PLAN.md` has the design. So far only the spike exists: a read-only test mod that writes down what your faction knows.

This is an unofficial community modification, not affiliated with or endorsed by Shockfront Studios.

## Build and install

1. Unpack BepInEx 5 (Windows x64) into the game folder.
2. On Linux, set the game's Steam launch option to `WINEDLLOVERRIDES="winhttp=n,b" %command%`.
3. `dotnet build -c Release mod`
4. Copy `mod/bin/Release/netstandard2.1/NuclearOptionAwacs.dll` to `<game>/BepInEx/plugins/`.

`dotnet run --project test/Check` checks the parts that need no game.

## Try the spike

Fly a mission. In `<game>/BepInEx/`:

- `awacs-spike.log`: once a second, every unit your in-game map should show, with bearing and range from you. Overwritten at each game start.
- `awacs-map.png`: the in-game map picture.
- `LogOutput.log`: errors, after a game update for example.

## Uninstall

Delete `BepInEx/`, `winhttp.dll`, `doorstop_config.ini`, `.doorstop_version` and `changelog.txt` from the game folder and remove the launch option.
