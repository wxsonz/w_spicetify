# tui-hud

[![check](https://github.com/wxsonz/w_spicetify/actions/workflows/check.yml/badge.svg)](https://github.com/wxsonz/w_spicetify/actions/workflows/check.yml)

Spotify drawn like a TUI, still used like Spotify. Box-drawing panes you can move and resize like tmux,
Bayer dither instead of gradients, Nerd Font icons. A Spicetify extension, with
[audio-hud](https://github.com/wxsonz/audio-hud) docked inside.

![Spotify with tui-hud](docs/screenshot.png)

```
./install.sh            # build, link the extension, enable it, run the HUD server whenever Spotify runs
spicetify apply         # restarts Spotify; needed once to load the extension
```

Panes, keys and how it works: [docs/GUIDE.md](docs/GUIDE.md).

## License

MIT, see [LICENSE](LICENSE).
