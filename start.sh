#!/usr/bin/env bash
# Starts the voice service and the scope together with the game, and hands the scope its token.
# Steam launch options:  WINEDLLOVERRIDES="winhttp=n,b" /full/path/to/start.sh %command%
here=$(dirname "$(readlink -f "$0")")
token_file=${AWACS_TOKEN_FILE:-"$HOME/.local/share/Steam/steamapps/common/Nuclear Option/BepInEx/config/NuclearOptionAwacs.token.txt"}
# Steam's libraries break programs of the system, so these run without them.
plain=(env -u LD_PRELOAD -u LD_LIBRARY_PATH)
host() { "${plain[@]}" "$@"; }

# The mod writes the token on the game's first start; the page reads it from this file next to itself.
token=
[[ -r $token_file ]] && read -r token < "$token_file"
if [[ $token =~ ^[0-9a-f]{48}$ && -d $here/dist ]]; then
  (umask 077; printf 'window.AWACS_TOKEN = "%s";\n' "$token" > "$here/dist/token.js")
fi

# A voice service already running is used as it is.
service=
if ! (exec 3<>/dev/tcp/127.0.0.1/${AWACS_VOICE_PORT:-42681}) 2>/dev/null; then
  uv=$(command -v uv || echo "$HOME/.local/bin/uv")
  # Not through host(): $! would be a shell around it, and the service would outlive the game.
  "${plain[@]}" "$uv" run --directory "$here/voice" python serve.py &
  service=$!
  trap 'kill "$service" 2>/dev/null' EXIT
fi

# A tab in the running Firefox, where that is the default browser; else whatever opens pages.
open_scope() {
  local page=$here/dist/index.html
  if [[ $(host xdg-settings get default-web-browser 2>/dev/null) == *firefox* ]] && command -v firefox >/dev/null; then
    # Started by the desktop, not by Steam: else Steam calls the game running until the browser closes.
    host systemd-run --user --quiet --collect -- firefox --new-tab "$page" 2>/dev/null || host firefox --new-tab "$page" &
  else
    host xdg-open "$page" &
  fi
}

# KDE only: a program may not raise itself on Wayland, the window manager has to. Done before the game's window appears.
raise_scope() {
  # Only into the private runtime folder: what KWin runs must not be open to others.
  command -v qdbus6 >/dev/null && [[ -n ${XDG_RUNTIME_DIR:-} ]] || return 0
  local script=$XDG_RUNTIME_DIR/awacs-raise.js
  echo 'for (const w of workspace.windowList()) if (w.caption.startsWith("AWACS")) workspace.activeWindow = w;' > "$script"
  sleep "${AWACS_RAISE_AFTER:-3}"
  host qdbus6 org.kde.KWin /Scripting org.kde.kwin.Scripting.unloadScript awacs-raise
  host qdbus6 org.kde.KWin /Scripting org.kde.kwin.Scripting.loadScript "$script" awacs-raise
  host qdbus6 org.kde.KWin /Scripting org.kde.kwin.Scripting.start
}

# A scope tab left open from before connects by itself, so none is opened then. Beside the game, which need not wait.
if [[ -f $here/dist/index.html ]]; then
  { host python3 -I "$here/voice/there.py" || open_scope; raise_scope >/dev/null 2>&1; } &
else
  echo "awacs: no dist/index.html, run pnpm build" >&2
fi

"$@"
