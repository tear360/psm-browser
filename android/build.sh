#!/usr/bin/env bash
# Builds the PSM Browser Android APK without Gradle: aapt2 + javac + d8 + apksigner.
set -euo pipefail

ANDROID_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$ANDROID_DIR/.." && pwd)"

if [ -z "${ANDROID_SDK_ROOT:-}" ] && [ -z "${ANDROID_HOME:-}" ] && [ -n "${LOCALAPPDATA:-}" ]; then
  SDK="$(cygpath -u "$LOCALAPPDATA")/Android/Sdk"
else
  SDK="${ANDROID_SDK_ROOT:-${ANDROID_HOME:-}}"
fi
SDK="${SDK%/}"

if [ -z "${JAVA_HOME:-}" ]; then
  for c in \
    "$HOME/.gradle/jdks/eclipse_adoptium-17-amd64-windows.2" \
    "$HOME/.gradle/jdks/azul_systems__inc_-21-amd64-windows.2" \
    "$HOME/jdk-25.0.3+9"; do
    if [ -x "$c/bin/java.exe" ]; then
      JAVA_HOME="$c"
      break
    fi
  done
fi

BUILD_TOOLS_VERSION="${BUILD_TOOLS_VERSION:-34.0.0}"
PLATFORM_VERSION="${PLATFORM_VERSION:-android-34}"
BUILD_TOOLS="$SDK/build-tools/$BUILD_TOOLS_VERSION"
PLATFORM="$SDK/platforms/$PLATFORM_VERSION/android.jar"
JAVA="$JAVA_HOME/bin/java.exe"
JAVAC="$JAVA_HOME/bin/javac.exe"
KEYTOOL="$JAVA_HOME/bin/keytool.exe"
PYTHON="${PYTHON:-python}"

if [ -z "${JAVA_HOME:-}" ] || [ ! -x "$JAVA" ]; then
  echo "JDK introuvable (JAVA_HOME vide)" >&2
  exit 1
fi
if [ ! -f "$PLATFORM" ] || [ ! -x "$BUILD_TOOLS/aapt2.exe" ]; then
  echo "Android SDK introuvable: $SDK" >&2
  exit 1
fi

VERSION="$(sed -n 's/.*android:versionName="\([^"]*\)".*/\1/p' "$ANDROID_DIR/AndroidManifest.xml" | head -n 1)"
if [ -z "$VERSION" ]; then
  echo "versionName introuvable dans AndroidManifest.xml" >&2
  exit 1
fi

BUILD_DIR="$ANDROID_DIR/build"
DIST_DIR="$ROOT/dist"
OUT_APK="$DIST_DIR/PSM-Browser-$VERSION-android.apk"

rm -rf "$BUILD_DIR"
mkdir -p "$BUILD_DIR/classes" "$BUILD_DIR/dex" "$BUILD_DIR/gen" "$BUILD_DIR/assets/web/fonts" "$DIST_DIR"

# Assets: shared fonts and stylesheet plus the Android-specific internal pages.
cp "$ANDROID_DIR/web/index.html" "$BUILD_DIR/assets/web/index.html"
cp "$ANDROID_DIR/web/app.js" "$BUILD_DIR/assets/web/app.js"
cp "$ANDROID_DIR/web/extra.css" "$BUILD_DIR/assets/web/extra.css"
cp "$ROOT/web/app.css" "$BUILD_DIR/assets/web/app.css"
cp "$ROOT/web/fonts/"*.ttf "$BUILD_DIR/assets/web/fonts/"

echo "==> ressources"
"$BUILD_TOOLS/aapt2.exe" compile --dir "$ANDROID_DIR/res" -o "$BUILD_DIR/res.zip"
"$BUILD_TOOLS/aapt2.exe" link \
  -o "$BUILD_DIR/base.apk" \
  -I "$PLATFORM" \
  --manifest "$ANDROID_DIR/AndroidManifest.xml" \
  -R "$BUILD_DIR/res.zip" \
  --java "$BUILD_DIR/gen" \
  -A "$BUILD_DIR/assets" \
  --auto-add-overlay

echo "==> compilation Java"
SOURCES="$(find "$BUILD_DIR/gen" "$ANDROID_DIR/src" -name '*.java' | tr '\n' ' ')"
"$JAVAC" -encoding UTF-8 -source 1.8 -target 1.8 -Xlint:-options \
  -bootclasspath "$PLATFORM" -d "$BUILD_DIR/classes" $SOURCES

echo "==> dex (minSdk 19)"
CLASSES="$(find "$BUILD_DIR/classes" -name '*.class' | tr '\n' ' ')"
"$JAVA" -cp "$BUILD_TOOLS/lib/d8.jar" com.android.tools.r8.D8 \
  --release --min-api 19 --lib "$PLATFORM" --output "$BUILD_DIR/dex" $CLASSES

"$PYTHON" "$ANDROID_DIR/tools/add_dex.py" "$BUILD_DIR/base.apk" "$BUILD_DIR/dex/classes.dex" "$BUILD_DIR/unaligned.apk"

echo "==> alignement et signature"
"$BUILD_TOOLS/zipalign.exe" -f 4 "$BUILD_DIR/unaligned.apk" "$BUILD_DIR/aligned.apk"

KEYSTORE="$ANDROID_DIR/psm-release.jks"
if [ ! -f "$KEYSTORE" ]; then
  "$KEYTOOL" -genkeypair -keystore "$KEYSTORE" -storepass psmbrowser -keypass psmbrowser \
    -alias psm -keyalg RSA -keysize 2048 -validity 10000 \
    -dname "CN=PSM Browser, O=TEAR36, C=FR" >/dev/null 2>&1
fi
"$JAVA" -jar "$BUILD_TOOLS/lib/apksigner.jar" sign \
  --ks "$KEYSTORE" --ks-key-alias psm --ks-pass pass:psmbrowser --key-pass pass:psmbrowser \
  --min-sdk-version 19 --out "$OUT_APK" "$BUILD_DIR/aligned.apk"
"$JAVA" -jar "$BUILD_TOOLS/lib/apksigner.jar" verify --verbose --print-certs "$OUT_APK"

ls -l "$OUT_APK"
echo "APK: $OUT_APK"
