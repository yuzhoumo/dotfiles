# Joe's dotfiles

This is a single repository with my personal dotfiles intended to work across
macOS, WSL, and most GNU/Linux distros.

## Install

Install [chezmoi](https://www.chezmoi.io/install/), then run:

```sh
chezmoi init https://github.com/yuzhoumo/dotfiles.git
chezmoi diff
chezmoi apply
```

To use an existing checkout instead, run these commands from the repo root:

```sh
chezmoi --source "$PWD" diff
./sync.sh
```

`sync.sh` runs `chezmoi apply` from this checkout. The source files live in
`home/`. Keep local Zsh settings in `home/dot_config/zsh/extra.zsh`, which Git
ignores.

All platforms use `~/Code/.editorconfig`. WSL skips Kitty and Ghostty. When
`WAYLAND_DISPLAY` is set, chezmoi also installs Hyprland, Mako, Rofi, and
Waybar. It preserves existing `monitors.conf` settings and removes unmanaged
files from `~/.config/waybar`.

## Full OS configurations

This repository is a dependency for my full OS setup automations listed below:

- [macOS configs](https://github.com/yuzhoumo/macos-configs)
- [openSUSE configs](https://github.com/yuzhoumo/opensuse-configs)
