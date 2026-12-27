#!/usr/bin/env bash
# Starts the voice service and the scope together with the game, and hands the scope its token.
# Steam launch options:  WINEDLLOVERRIDES="winhttp=n,b" /full/path/to/start.sh %command%
here=$(dirname "$(readlink -f "$0")")
token_file=${AWACS_TOKEN_FILE:-"$HOME/.local/share/Steam/steamapps/common/Nuclear Option/BepInEx/config/NuclearOptionAwacs.token.txt"}
# Steam's libraries break programs of the system, so these run without them.
host() { env -u LD_PRELOAD -u LD_LIBRARY_PATH "$@"; }

# The mod writes the token on the game's first start; the page reads it from this file next to itself.
token=
[[ -r $token_file ]] && read -r token < "$token_file"
if [[ $token =~ ^[0-9a-f]{48}$ && -d $here/dist ]]; then
  (umask 077; printf 'window.AWACS_TOKEN = "%s";\n' "$token" > "$here/dist/token.js")
fi

# A voice service already running is used as it is.
service=
if ! (exec 3<>/dev/tcp/127.0.0.1/42681) 2>/dev/null; then
  uv=$(command -v uv || echo "$HOME/.local/bin/uv")
  host "$uv" run --directory "$here/voice" python serve.py &
  service=$!
fi

# A window of its own in front, where Firefox is the default browser; else whatever opens pages.
open_scope() {
  local page=$here/dist/index.html
  if [[ $(host xdg-settings get default-web-browser 2>/dev/null) == *firefox* ]] && command -v firefox >/dev/null; then
    # Started by the desktop, not by Steam: else Steam calls the game running until the browser closes.
    host systemd-run --user --quiet --collect -- firefox --new-window "$page" 2>/dev/null || host firefox --new-window "$page" &
  else
    host xdg-open "$page" &
  fi
}

# KDE only: a program may not raise itself on Wayland, the window manager has to. Done before the game's window appears.
raise_scope() {
  command -v qdbus6 >/dev/null || return 0
  local script=${XDG_RUNTIME_DIR:-/tmp}/awacs-raise.js
  echo 'for (const w of workspace.windowList()) if (w.caption.startsWith("AWACS")) workspace.activeWindow = w;' > "$script"
  sleep "${AWACS_RAISE_AFTER:-3}"
  host qdbus6 org.kde.KWin /Scripting org.kde.kwin.Scripting.unloadScript awacs-raise
  host qdbus6 org.kde.KWin /Scripting org.kde.kwin.Scripting.loadScript "$script" awacs-raise
  host qdbus6 org.kde.KWin /Scripting org.kde.kwin.Scripting.start
}

if [[ -f $here/dist/index.html ]]; then
  open_scope
  raise_scope >/dev/null 2>&1 &
else
  echo "awacs: no dist/index.html, run pnpm build" >&2
fi

"$@"
status=$?
[[ $service ]] && kill "$service" 2>/dev/null
exit $status
