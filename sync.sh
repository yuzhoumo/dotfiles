#!/bin/sh
set -eu
cd "$(dirname "$0")"

config=${HOME:?}/.config
agent=$HOME/.local/share/pi/agent

copy_config() {
  mkdir -p "$config/$1"
  cp -RP "$1/." "$config/$1/"
}

for app in git npm nvim tmux vim wget; do
  copy_config "$app"
done

if ! grep -qi microsoft /proc/version 2>/dev/null; then
  copy_config kitty
  copy_config ghostty
fi

if [ -n "${WAYLAND_DISPLAY:-}" ]; then
  mkdir -p "$config/hypr"
  for file in hyprland/*; do
    if [ "$file" = hyprland/monitors.conf ] && [ -e "$config/hypr/monitors.conf" ]; then
      continue
    fi
    cp "$file" "$config/hypr/"
  done
  copy_config mako
  copy_config rofi
  rm -rf "$config/waybar"
  copy_config waybar
fi

mkdir -p "$HOME/Code" "$config/zsh"
cp editor/.editorconfig "$HOME/Code/"
cp zsh/.zshenv "$HOME/"
cp -RP zsh/.zshrc zsh/plugins "$config/zsh/"
if [ -f zsh/extra.zsh ]; then
  cp zsh/extra.zsh "$config/zsh/"
fi

mkdir -p "$config/pi"
mkdir -p -m 700 "$agent"
for item in APPEND_SYSTEM.md extensions mcp.json settings.json skills themes; do
  cp -RP "pi/$item" "$config/pi/"
  if [ -L "$agent/$item" ]; then
    rm "$agent/$item"
  fi
  if [ -e "$agent/$item" ]; then
    echo "Refusing to replace $agent/$item" >&2
    exit 1
  fi
  ln -s "$config/pi/$item" "$agent/$item"
done
rm -f "$config/pi/extensions/calm.ts"
