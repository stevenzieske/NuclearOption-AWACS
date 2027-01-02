#!/usr/bin/env bash
# Runs with the game and waits for its AWACS menu button: then it starts the voice service and the scope, and hands the scope its token.
# Steam launch options:  WINEDLLOVERRIDES="winhttp=n,b" /full/path/to/start.sh %command%
here=$(dirname "$(readlink -f "$0")")
# The game's folder: where Steam's program lies, so another Steam library works too.
game="$HOME/.local/share/Steam/steamapps/common/Nuclear Option"
for arg in "$@"; do [[ $arg == */NuclearOption.exe ]] && game=${arg%/*}; done
export AWACS_TOKEN_FILE=${AWACS_TOKEN_FILE:-"$game/BepInEx/config/NuclearOptionAwacs.token.txt"}
# The mod's button writes this file: "tab" to open a scope, "raise" where one is connected already,
# "voice" by itself for a scope left open from the last game: nothing comes to the front.
request="$game/BepInEx/config/NuclearOptionAwacs.start"

# A tab in the running Firefox, where that is the default browser; else whatever opens pages.
open_scope() {
  local page=$here/dist/index.html
  if [[ $(xdg-settings get default-web-browser 2>/dev/null) == *firefox* ]] && command -v firefox >/dev/null; then
    # Started by the desktop, not by Steam: else Steam calls the game running until the browser closes.
    systemd-run --user --quiet --collect -- firefox --new-tab "$page" 2>/dev/null || firefox --new-tab "$page" &
  else
    xdg-open "$page" &
  fi
}

# KDE only: a program may not raise itself on Wayland, the window manager has to.
raise_scope() {
  # Only into the private runtime folder: what KWin runs must not be open to others.
  command -v qdbus6 >/dev/null && [[ -n ${XDG_RUNTIME_DIR:-} ]] || return 0
  local script=$XDG_RUNTIME_DIR/awacs-raise.js
  echo 'for (const w of workspace.windowList()) if (w.caption.startsWith("AWACS")) workspace.activeWindow = w;' > "$script"
  sleep "${AWACS_RAISE_AFTER:-3}"
  qdbus6 org.kde.KWin /Scripting org.kde.kwin.Scripting.unloadScript awacs-raise
  qdbus6 org.kde.KWin /Scripting org.kde.kwin.Scripting.loadScript "$script" awacs-raise
  qdbus6 org.kde.KWin /Scripting org.kde.kwin.Scripting.start
}

launch() {
  if [[ ! -f $here/dist/index.html ]]; then
    echo "awacs: no dist/index.html, run pnpm build" >&2
    return
  fi
  # The mod writes the token on the game's first start; the page reads it from this file next to itself.
  local token=
  [[ -r $AWACS_TOKEN_FILE ]] && read -r token < "$AWACS_TOKEN_FILE"
  if [[ $token =~ ^[0-9a-f]{48}$ ]]; then
    (umask 077; printf 'window.AWACS_TOKEN = "%s";\n' "$token" > "$here/dist/token.js")
  fi
  # A voice service already running is used as it is.
  if ! { [[ -n $service ]] && kill -0 "$service" 2>/dev/null; } && ! (exec 3<>/dev/tcp/127.0.0.1/${AWACS_VOICE_PORT:-42681}) 2>/dev/null; then
    "$(command -v uv || echo "$HOME/.local/bin/uv")" run --directory "$here/voice" python serve.py &
    service=$!
  fi
  [[ $1 == tab ]] && open_scope
  [[ $1 == voice ]] || raise_scope >/dev/null 2>&1
}

watch() {
  # Steam's libraries break programs of the system, so everything started here runs without them.
  unset LD_PRELOAD LD_LIBRARY_PATH
  service=
  trap '[[ -n $service ]] && kill "$service" 2>/dev/null' EXIT
  trap 'exit 0' TERM
  local what
  while :; do
    # Only a whole line: the mod may still be writing.
    if [[ -f $request ]] && read -r what < "$request"; then
      rm -f "$request"
      launch "$what"
    fi
    sleep 1
  done
}

# A request left from before is no click of this game.
rm -f "$request"
watch &
watcher=$!
# The voice service ends with the game: the watcher takes it along.
trap 'kill "$watcher" 2>/dev/null; wait "$watcher" 2>/dev/null' EXIT

"$@"
