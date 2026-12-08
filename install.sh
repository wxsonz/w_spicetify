#!/usr/bin/env bash
# tui-hud: Spotify as a TUI with audio-hud docked inside it.
#   ./install.sh           link the extension, enable it in Spicetify, run the HUD server whenever Spotify runs
#   ./install.sh --apply   also `spicetify apply` (restarts Spotify)
#   ./install.sh --remove  undo all of it
set -euo pipefail
here="$(dirname "$(readlink -f "$0")")"
hud="${AUDIO_HUD:-$HOME/_dot/audio-hud}"
ext="${XDG_CONFIG_HOME:-$HOME/.config}/spicetify/Extensions"
units="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"

if [[ ${1:-} == --remove ]]; then
  systemctl --user disable --now tui-hud-watch.service 2>/dev/null || true
  systemctl --user stop audio-hud.service 2>/dev/null || true
  rm -f "$units/tui-hud-watch.service" "$units/audio-hud.service" "$ext/tui-hud.js"
  systemctl --user daemon-reload
  spicetify -q config extensions tui-hud.js- || true
  echo "removed; run \`spicetify apply\` to drop it from Spotify"
  exit 0
fi

[[ -x $hud/audio-hud ]] || { echo "audio-hud not found at $hud (set AUDIO_HUD)"; exit 1; }

# 1. the extension: built from tui-hud.ts (decisions/001) and linked, so a rebuild goes live on the next apply
#    (node dev.mjs builds and loads it without one; `make install` copies a new build in without a restart)
(cd "$here" && npm ci --silent && npm run -s build -- --log-level=warning)
mkdir -p "$ext"
ln -sfn "$here/build/tui-hud.js" "$ext/tui-hud.js"
spicetify -q config extensions tui-hud.js

# 2. the HUD server, only while Spotify runs
mkdir -p "$units"
node_dir="$(dirname "$(command -v node)")"
cat > "$units/audio-hud.service" <<UNIT
[Unit]
Description=audio-hud server (the analysis behind Spotify's tui-hud pane)

[Service]
Environment=PATH=$node_dir:/usr/local/bin:/usr/bin:/bin
ExecStart=$hud/audio-hud serve
Restart=on-failure
RestartSec=2
UNIT
cat > "$units/tui-hud-watch.service" <<UNIT
[Unit]
Description=Start audio-hud.service while Spotify runs

[Service]
ExecStart=$here/spotify-watch.sh
Restart=always
RestartSec=5

[Install]
WantedBy=default.target
UNIT
systemctl --user daemon-reload
systemctl --user enable --now tui-hud-watch.service
echo "installed: extension tui-hud.js, tui-hud-watch.service (runs audio-hud.service with Spotify)"

if [[ ${1:-} == --apply ]]; then spicetify -q apply; else echo "run \`spicetify apply\` (restarts Spotify) to load the extension"; fi
