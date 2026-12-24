# Joe's dotfiles

This is a single repository with my personal dotfiles intended to work across
macOS, WSL, and most GNU/Linux distros.

## Install

Run `./sync.sh` from the repository root to copy configs into your home
directory and link Pi's agent files to `~/.config/pi`. Run it again after
changing the source files. Keep local Zsh settings in `zsh/extra.zsh`,
which Git ignores.

All platforms use `~/Code/.editorconfig`. WSL skips Kitty and Ghostty. When
`WAYLAND_DISPLAY` is set, the script also installs Hyprland, Mako, Rofi, and
Waybar. It preserves existing `monitors.conf` settings and replaces the
entire `~/.config/waybar` directory.

## Full OS configurations

This repository is a dependency for my full OS setup automations listed below:

- [macOS configs](https://github.com/yuzhoumo/macos-configs)
- [openSUSE configs](https://github.com/yuzhoumo/opensuse-configs)
