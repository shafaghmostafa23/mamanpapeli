#!/usr/bin/env bash
# Builds the Android app (a WebView of the student site) without Android Studio or Gradle.
#
# On the server only three Debian/Ubuntu packages are needed:
#   apt-get install -y aapt zipalign apksigner
# The parts those can't make are kept in prebuilt/ (made with  bash build.sh --dex  on a machine
# that also has: android-sdk-platform-23 dalvik-exchange, i.e. Ubuntu):
#   prebuilt/framework-res.zip  Android's own resource table (from android-23 android.jar)
#   prebuilt/classes.dex        the compiled app code (src/); rebuild it when src/ changes
#
#   Usage: bash apps/android/build.sh [out.apk]      build the app
#          bash apps/android/build.sh --dex          rebuild prebuilt/classes.dex from src/
#   APP        student (default) or admin: which app (its package, name and start page)
#   SITE_URL   page to open          (default https://mamanpapeli.ir/ — /admin/ for the admin app)
#   VERSION    version name          (default 1.0.<git commit count>)
#   KEYSTORE   signing key           (default ~/.mamanpapeli/android.keystore; made on first run)
#
# Keep the keystore (and its .pass file) safe: every later version must be signed with the same key,
# or phones refuse to update and the app has to be uninstalled first.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
PRE=$HERE/prebuilt
W=$(mktemp -d)
trap 'rm -rf "$W"' EXIT
need() { command -v "$1" >/dev/null || { echo "missing $1 — apt-get install -y $2" >&2; exit 1; }; }

if [ "${1:-}" = "--dex" ]; then
  JAR=$(ls -d /usr/lib/android-sdk/platforms/android-*/android.jar 2>/dev/null | sort -V | tail -1)
  DX=$(command -v dx || command -v dalvik-exchange || ls /usr/lib/android-sdk/build-tools/*/dx 2>/dev/null | tail -1 || true)
  [ -n "$JAR" ] && [ -n "$DX" ] || { echo "needs android-sdk-platform-23 and dalvik-exchange (Ubuntu)" >&2; exit 1; }
  mkdir -p "$W/classes"
  # dx reads Java 8 class files; the code has no lambdas
  javac -nowarn -Xlint:-options --release 8 -classpath "$JAR" -d "$W/classes" $(find "$HERE/src" -name '*.java')
  "$DX" --dex --min-sdk-version=21 --output="$PRE/classes.dex" "$W/classes"
  (cd "$HERE" && find src -name '*.java' | sort | xargs sha1sum) > "$PRE/classes.dex.src"
  echo "wrote $PRE/classes.dex"
  exit 0
fi

need aapt2 aapt
need zipalign zipalign
need apksigner apksigner
need keytool default-jre-headless
need zip zip
(cd "$HERE" && find src -name '*.java' | sort | xargs sha1sum | cmp -s - "$PRE/classes.dex.src") \
  || echo "WARNING: src/ changed since prebuilt/classes.dex was made; run  bash apps/android/build.sh --dex  on Ubuntu" >&2

APP=${APP:-student}
case "$APP" in
  student) PACKAGE=ir.mamanpapli.student; LABEL='مامان پاپلی'; DEF_URL=https://mamanpapeli.ir/ ;;
  admin) PACKAGE=ir.mamanpapli.admin; LABEL='پنل مامان پاپلی'; DEF_URL=https://mamanpapeli.ir/admin/ ;;
  *) echo "APP is student or admin" >&2; exit 1 ;;
esac
OUT=${1:-$HERE/build/mamanpapeli-$APP.apk}
SITE_URL=${SITE_URL:-$DEF_URL}
HOST=$(printf '%s' "$SITE_URL" | sed -E 's#^https://([^/:]+).*#\1#; s#^www\.##')
CODE=$(git -C "$HERE" rev-list --count HEAD 2>/dev/null || echo 1)
VERSION=${VERSION:-1.0.$CODE}
KEYSTORE=${KEYSTORE:-$HOME/.mamanpapeli/android.keystore}

# manifest + the site address (read by the app as string resources)
sed "s#__HOST__#$HOST#g; s#__PACKAGE__#$PACKAGE#g" "$HERE/AndroidManifest.xml" > "$W/AndroidManifest.xml"
mkdir -p "$W/res/values"
cat > "$W/res/values/site.xml" <<X
<?xml version="1.0" encoding="utf-8"?>
<resources>
    <string name="app_name">$LABEL</string>
    <string name="site_url" translatable="false">$SITE_URL</string>
    <string name="site_host" translatable="false">$HOST</string>
</resources>
X

# resources → apk, then the prebuilt code
aapt2 compile --dir "$HERE/res" -o "$W/res.zip"
aapt2 compile --dir "$W/res" -o "$W/site.zip"
aapt2 link -o "$W/unsigned.apk" -I "$PRE/framework-res.zip" --manifest "$W/AndroidManifest.xml" \
  --min-sdk-version 21 --target-sdk-version 34 --version-code "$CODE" --version-name "$VERSION" \
  --auto-add-overlay "$W/res.zip" "$W/site.zip"
cp "$PRE/classes.dex" "$W/classes.dex"
(cd "$W" && zip -qj unsigned.apk classes.dex)

# signing key: made once, then reused for every version
if [ ! -f "$KEYSTORE" ]; then
  install -d -m 700 "$(dirname "$KEYSTORE")"
  head -c 18 /dev/urandom | base64 | tr -d '/+=' > "$KEYSTORE.pass"
  chmod 600 "$KEYSTORE.pass"
  keytool -genkeypair -keystore "$KEYSTORE" -storetype PKCS12 -alias mamanpapeli -keyalg RSA -keysize 2048 -validity 10000 \
    -storepass:file "$KEYSTORE.pass" -dname "CN=Maman Papeli, O=Maman Papeli, C=IR" >/dev/null 2>&1
  chmod 600 "$KEYSTORE"
  echo "new signing key: $KEYSTORE (back it up with $KEYSTORE.pass)"
fi

mkdir -p "$(dirname "$OUT")"
zipalign -f -p 4 "$W/unsigned.apk" "$W/aligned.apk"
apksigner sign --ks "$KEYSTORE" --ks-pass "file:$KEYSTORE.pass" --ks-key-alias mamanpapeli --out "$OUT" "$W/aligned.apk"
rm -f "$OUT.idsig"
apksigner verify "$OUT"
echo "built $OUT ($APP $VERSION, $(du -k "$OUT" | cut -f1) KB) → $SITE_URL"
