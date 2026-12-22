export PATH="${HOME}/.local/share/cdecli:${PATH}"
export PATH="${HOME}/.local/bin:${PATH}"

export WORK_SCRIPTS_ROOT="${HOME}/Code/work/scripts"
export PATH="${WORK_SCRIPTS_ROOT}/bin:${PATH}"
source "${WORK_SCRIPTS_ROOT}/zsh/kubeconf.zsh"

export PATH="/opt/homebrew/opt/dotnet@8/bin:$PATH"

alias copilot="copilot --yolo"

export ARTIFACTS_CREDENTIALPROVIDER_FORCE_CANSHOWDIALOG_TO=true

if [[ ":${PATH}:" != *":/Users/joemo/.config/agency/CurrentVersion:"* ]]; then
    export PATH="/Users/joemo/.config/agency/CurrentVersion:${PATH}"
fi
