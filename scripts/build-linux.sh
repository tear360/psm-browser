#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

npx electron-builder --linux AppImage --x64
bash scripts/build-flatpak.sh
