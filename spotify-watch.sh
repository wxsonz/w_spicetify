#!/usr/bin/env bash
# Runs audio-hud.service (the HUD server) exactly while Spotify runs. Started by tui-hud-watch.service.
# Checks with builtins and one pgrep every 2 s: close to free.
set -u
while :; do
  pid=$(pgrep -o -x spotify) || { sleep 2; continue; }
  systemctl --user start audio-hud.service
  while kill -0 "$pid" 2>/dev/null; do sleep 2; done
  # a Spotify restart (spicetify apply) comes back within seconds: keep the server through it
  sleep 5
  pgrep -x spotify >/dev/null || systemctl --user stop audio-hud.service
done
