#!/bin/sh
# Compatibility entry point for OS setup scripts.
cd "$(dirname "$0")" || exit 1
exec chezmoi --source "$PWD" apply "$@"
