#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

APP_ID="com.psm.browser"
VERSION="$(sed -n 's/^[[:space:]]*"version": "\([^"]*\)".*/\1/p' package.json | head -1)"
BUILD_DIR="build/flatpak-build"
REPO_DIR="build/flatpak-repo"
BUNDLE="dist/PSM-Browser-${VERSION}-x86_64.flatpak"

if [ ! -x dist/linux-unpacked/psm-browser ]; then
  echo "dist/linux-unpacked/psm-browser is missing. Build the Linux package first." >&2
  exit 1
fi

rm -rf "$BUILD_DIR" "$REPO_DIR"
mkdir -p "$REPO_DIR" dist

flatpak-builder --force-clean --default-branch=stable --repo="$REPO_DIR" "$BUILD_DIR" flatpak/com.psm.browser.yml
flatpak build-bundle "$REPO_DIR" "$BUNDLE" "$APP_ID" stable
echo "Flatpak bundle: $BUNDLE"
