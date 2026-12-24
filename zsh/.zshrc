###############################################################################
# Extras                                                                      #
###############################################################################

# Source extra configs if available (not committed to git)
[ -e "${HOME}/.config/zsh/extra.zsh" ] && . "${HOME}/.config/zsh/extra.zsh"

###############################################################################
# XDG Base Directory Exports                                                  #
###############################################################################

# Explicitly define default XDG paths
export XDG_CACHE_HOME="${HOME}/.cache"
export XDG_CONFIG_HOME="${HOME}/.config"
export XDG_DATA_HOME="${HOME}/.local/share"
export XDG_STATE_HOME="${HOME}/.local/state"

# Keep the first occurrence of each PATH entry across reloads and nested shells.
typeset -U path PATH

# Set Ansible config locations
export ANSIBLE_HOME="${XDG_CONFIG_HOME}/ansible"
export ANSIBLE_CONFIG="${XDG_CONFIG_HOME}/ansible.cfg"
export ANSIBLE_GALAXY_CACHE_DIR="${XDG_CACHE_HOME}/ansible/galaxy_cache"
export ANSIBLE_LOCAL_TEMP="${XDG_CACHE_HOME}/ansible/tmp"
export ANSIBLE_SSH_CONTROL_PATH_DIR="${XDG_CACHE_HOME}/ansible/cp"
export ANSIBLE_ASYNC_DIR="${XDG_STATE_HOME}/ansible/async"

# Set azure config locations
export AZURE_CONFIG_DIR="${XDG_DATA_HOME}/azure"
export AZURE_DEVOPS_EXT_CONFIG_DIR="${XDG_CONFIG_HOME}/azure-devops"

# Set history files
[[ -d "$XDG_STATE_HOME/redis" ]] || mkdir -p "$XDG_STATE_HOME/redis"
export HISTFILE="${XDG_STATE_HOME}/zsh_history"
export LESSHISTFILE="${XDG_STATE_HOME}/lesshst"
export NODE_REPL_HISTORY="${XDG_STATE_HOME}/node_repl_history"
export PYTHON_HISTORY="${XDG_STATE_HOME}/python_history"

# Redis CLI
export REDISCLI_HISTFILE="${XDG_STATE_HOME}/redis/rediscli_history"
export REDISCLI_RCFILE="${XDG_CONFIG_HOME}/redis/redisclirc"

# Go path (must be different dir from go installation)
export GOPATH="${XDG_DATA_HOME}/gopath"
export GOMODCACHE="${XDG_CACHE_HOME}/gopath/mod"
export PATH="${PATH}:/usr/local/go/bin:${GOPATH}/bin"

# Ruby gem/bundle
export GEM_HOME="${XDG_DATA_HOME}/gem"
export BUNDLE_USER_CACHE="${XDG_CACHE_HOME}/bundle"
export BUNDLE_USER_CONFIG="${XDG_CONFIG_HOME}/bundle/config"
export BUNDLE_USER_PLUGIN="${XDG_DATA_HOME}/bundle"

# Rust settings
export CARGO_HOME="${XDG_DATA_HOME}/cargo"
export RUSTUP_HOME="${XDG_DATA_HOME}/rustup"

# Node settings
export NPM_CONFIG_USERCONFIG="${XDG_CONFIG_HOME}/npm/npmrc"

# Local Kubernetes config location
export KUBECONFIG="${XDG_CONFIG_HOME}/kube/config"
export KUBECACHEDIR="${XDG_CACHE_HOME}/kube"

# Local minikube config location
export MINIKUBE_HOME="${XDG_DATA_HOME}/minikube"

# mitmproxy rebindings
alias mitmproxy="mitmproxy --set confdir=${XDG_CONFIG_HOME}/mitmproxy"
alias mitmweb="mitmweb --set confdir=${XDG_CONFIG_HOME}/mitmproxy"

# wget config and hsts file
export WGETRC="${XDG_CONFIG_HOME}/wget/wgetrc"
alias wget="wget --hsts-file=\"${XDG_STATE_HOME}/wget/hsts\""

# Set nvm install location
export NVM_DIR="${XDG_DATA_HOME}/nvm"

# Set fzf install location
export FZF_PATH="${XDG_DATA_HOME}/fzf"

# Set ollama models directory
export OLLAMA_MODELS="${XDG_DATA_HOME}/ollama/models"

# Set gpg location
export GNUPGHOME="${XDG_DATA_HOME}/gnupg"

# Set docker location
export DOCKER_CONFIG="${XDG_CONFIG_HOME}/docker"

# Add zsh-fzf bin to path
export PATH="${XDG_CONFIG_HOME}/zsh/plugins/zsh-fzf/bin:${PATH}"

# GTK 2 (prevents ~/.gtkrc-2.0)
export GTK2_RC_FILES="${XDG_CONFIG_HOME}/gtk-2.0/gtkrc"

###############################################################################
# Other Exports                                                               #
###############################################################################

# Set PATH so it includes user's private bin if it exists
if [ -d "${HOME}/.local/bin" ] && [[ ":${PATH}:" != *":${HOME}/.local/bin:"* ]]; then
    export PATH="${HOME}/.local/bin:${PATH}"
fi

# Make neovim the default editor
export EDITOR="nvim"

# Prefer US English and use UTF-8
export LANG="en_US.UTF-8"

# Highlight bold text in manual pages.
export LESS_TERMCAP_md=$'\e[1;33m'
export LESS_TERMCAP_me=$'\e[0m'

###############################################################################
# Terminal Specific                                                           #
###############################################################################

if [[ -n "$KITTY_WINDOW_ID" ]]; then
  alias light="kitten @set-colors --all ${HOME}/.config/kitty/themes/latte.conf"
  alias dark="kitten @set-colors --all ${HOME}/.config/kitty/themes/mocha.conf"
fi

###############################################################################
# OS Specific                                                                 #
###############################################################################

if [[ "$OSTYPE" == darwin* ]]; then

  # Homebrew security and privacy settings
  export HOMEBREW_NO_ANALYTICS=1
  export HOMEBREW_NO_INSECURE_REDIRECT=1
  export HOMEBREW_CASK_OPTS=--require-s

  # Add Homebrew to path
  eval "$(/opt/homebrew/bin/brew shellenv)"

  # Use GNU find instead of macos
  export PATH=/opt/homebrew/opt/findutils/libexec/gnubin:$PATH

  # Avoid issues with `gpg` as installed via Homebrew.
  # https://stackoverflow.com/a/42265848/96656
  export GPG_TTY=$TTY

  # Set work directory for git repos
  export CODE_DIR="${HOME}/Code"

  # Set desktop directory
  export DESKTOP_DIR="${HOME}/Desktop"

  # Hide/show all desktop icons (useful when presenting)
  alias hidedesktop="defaults write com.apple.finder CreateDesktop -bool false && killall Finder"
  alias showdesktop="defaults write com.apple.finder CreateDesktop -bool true && killall Finder"

  locip() {
    # macOS ipconfig needs an interface name. Use the default route instead of assuming en0.
    local iface=$(route -n get default | awk '/interface:/ {print $2; exit}')
    [[ -n "$iface" ]] && ipconfig getifaddr "$iface"
  }

  # Upgrade homebrew and neovim
  alias upgrade="nvim --headless \"+Lazy! sync\" +qa && brew update && brew upgrade"

elif grep -q microsoft /proc/version; then

  # Retrieve Windows username and remove \r carriage return
  username=$(powershell.exe /c 'echo $env:UserName' | sed -e 's/\r//g')

  # Set work directory for git repos
  export CODE_DIR="${HOME}/code"

  # Set desktop directory
  export DESKTOP_DIR="/mnt/c/Users/${username}/Desktop"

  alias open="explorer.exe"
  alias pbcopy='clip.exe'
  alias pbpaste='powershell.exe -NoProfile -Command "[Console]::Write((Get-Clipboard -Raw))"'

else

  # Set work directory for git repos
  export CODE_DIR="${HOME}/Code"

  # Set desktop directory
  export DESKTOP_DIR="${HOME}/Desktop"

  # Set input method to use ibus
  export GTK_IM_MODULE="ibus"
  export QT_IM_MODULE="ibus"
  export SDL_IM_MODULE="ibus"
  export XMODIFIERS="@im=ibus"

  # Set kitty to use ibus
  alias kitty="GLFW_IM_MODULE=ibus command kitty"

  # Normalize open for Linux
  alias open="xdg-open"

  # Select clipboard manager based on desktop environment
  if [[ -n "$WAYLAND_DISPLAY" ]]; then
    alias pbcopy='wl-copy'
    alias pbpaste='wl-paste --no-newline'
  elif [[ -n "$DISPLAY" ]]; then
    alias pbcopy='xclip -selection clipboard'
    alias pbpaste='xclip -selection clipboard -o'
  fi

  locip() {
    # Linux can list several interface addresses. Return just the first.
    hostname -I | awk '{print $1}'
  }
fi

###############################################################################
# Work-Specific                                                               #
###############################################################################

if [[ -f "${CODE_DIR}/work/scripts/shell/zsh/env.zsh" ]]; then
  source "${CODE_DIR}/work/scripts/shell/zsh/env.zsh"
fi

###############################################################################
# Plugins & Tweaks                                                            #
###############################################################################

# Load nvm on first use without switching away from the Node already on PATH.
if [[ -s "$NVM_DIR/nvm.sh" ]]; then
  nvm() {
    unfunction nvm
    source "$NVM_DIR/nvm.sh" --no-use || return
    nvm "$@"
  }
fi

# Define plugin directory
plugdir="${HOME}/.config/zsh/plugins"

# Configure prompt
fpath+="${plugdir}/pure"
zstyle :prompt:pure:git:stash show yes
zstyle :prompt:pure:path color cyan
zstyle :prompt:pure:prompt:success color green
zstyle :prompt:pure:prompt:error color magenta
source "${plugdir}/pure/pure.zsh"

# De-duplicate history
HISTSIZE=1000000
SAVEHIST=1000000
setopt appendhistory
setopt sharehistory
setopt hist_ignore_space
setopt hist_ignore_all_dups
setopt hist_save_no_dups
setopt hist_find_no_dups
setopt extended_history

# Enable vim keybindings
bindkey -v

# FZF keybindings
bindkey ^R history-incremental-search-backward
bindkey ^s history-incremental-search-forward

# Load zsh-defer plugin
. "${plugdir}/zsh-defer/zsh-defer.plugin.zsh"

function init_completions() {
  # Enable (#q...) for the cache age check without changing globbing in other plugins.
  setopt localoptions extendedglob
  autoload -Uz compinit
  local dump="${XDG_CACHE_HOME}/zsh/.zcompdump"
  [[ -d "${dump:h}" ]] || mkdir -p "${dump:h}"

  # Skip checks for a regular cache file modified less than 24 hours ago.
  if [[ -n ${dump}(#qN.mh-24) ]]; then
    compinit -C -d "$dump"
  else
    # compinit leaves the timestamp unchanged if the cache is still valid.
    # Record successful check with touch, or every new shell will recheck it.
    compinit -d "$dump" && touch -c "$dump"
  fi
}

function deferred_init() {
  init_completions

  # Case-insensitive completion
  zstyle ':completion*' matcher-list 'm:{a-z}={A-Za-z}'

  # Load plugins
  . "${plugdir}/zsh-fzf/fzf-zsh-plugin.plugin.zsh"
  . "${plugdir}/zsh-autosuggestions/zsh-autosuggestions.zsh"
  . "${plugdir}/zsh-syntax-highlighting/zsh-syntax-highlighting.zsh"
}

zsh-defer deferred_init

###############################################################################
# Re-Bindings and Shortcuts                                                   #
###############################################################################

# Enable aliases to be sudo’ed
alias sudo="sudo "

# Prompt user by default
alias mv="mv -i"
alias rm="rm -i"

# List all files by default, excluding . and ..
alias ls="command ls -A"

# List all files by default, excluding . and ..
alias ls="command ls -A"

# List all files with trailing slashes for directories
alias l="ls -vCF --group-directories-first --color=auto"

# List all files in long human readable format, excluding . and ..
alias ll="ls -vlhAF --group-directories-first --color=auto"

# Rebind vim to neovim
alias vim="nvim"

# Always enable colored `grep` output
# Note: `GREP_OPTIONS="--color=auto"` is deprecated, hence the alias usage
alias grep="grep --color=auto"

# Easier navigation
alias c="clear"
alias ..="cd .."
alias ...="cd ../.."
alias ....="cd ../../.."

# Git shortcuts
alias g="git"
alias ga="git add ."
alias gc="git commit -m"
alias status="git status"
alias push="git push"
alias pull="git pull"

# Desktop shortcut
alias desk="cd ${DESKTOP_DIR}"

# Code directory shortcuts
alias yuz="cd ${CODE_DIR}/yuzhoumo"
alias pan="cd ${CODE_DIR}/ppanda"
alias con="cd ${CODE_DIR}/yuzhoumo/configs"
alias dot="cd ${CODE_DIR}/yuzhoumo/dotfiles"
alias syncdot="${CODE_DIR}/yuzhoumo/dotfiles/sync.sh && reload"

# Reload the shell (i.e. invoke as a login shell)
alias reload="exec ${SHELL} -l"

# Print each PATH entry on a separate line
alias path='echo -e ${PATH//:/\\n}'

# Trim new lines and copy to clipboard
alias copy="tr -d '\n' | pbcopy"

# Get public IP address
alias pubip="dig +short myip.opendns.com @resolver1.opendns.com"

# Recursively delete MacOS `.DS_Store` files
alias cleands="find . -type f -name '*.DS_Store' -ls -delete"

# Mirror site for offline browsing using wget
alias mirror="wget --mirror --convert-links --adjust-extension --page-requisites --no-parent"

# Download YouTube video as MP3 audio
alias mp3="yt-dlp --extract-audio --audio-format mp3"

# Download YouTube video as MP4
alias mp4="yt-dlp -f 'bestvideo[ext=mp4]+bestaudio[ext=m4a]/mp4'"

# Merge PDF files, preserving hyperlinks
# Usage: `mergepdf input{1,2,3}.pdf`
alias mergepdf='gs -q -dNOPAUSE -dBATCH -sDEVICE=pdfwrite -sOutputFile=_merged.pdf'

# URL-encode strings
urlencode() {
  python3 -c 'import sys, urllib.parse; print(urllib.parse.quote_plus(sys.argv[1]))' "$1"
}

# Canonical hex dump; some systems have this symlinked
command -v hd > /dev/null || alias hd="hexdump -C"

###############################################################################
# Functions                                                                   #
###############################################################################

# Note: add unalias before function defs if any conflict exists
# (added due to `alias o=less` being set on openSUSE)

# `o` with no args opens the current directory, otherwise opens given location
alias o >/dev/null 2>&1 && unalias o
function o() {
  if [ $# -eq 0 ]; then
    open .
  else
    open "$@"
  fi
}

# Create a new directory and enter it
alias mkd >/dev/null 2>&1 && unalias mkd
function mkd() {
  mkdir -p "$@" && cd "$_"
}

# Use Git’s colored diff when available
hash git &>/dev/null;
if [ $? -eq 0 ]; then
  alias diff >/dev/null 2>&1 && unalias diff
  function diff() {
    git diff --no-index --color-words "$@"
  }
fi
