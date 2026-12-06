#!/usr/bin/env bash
# Builds the Android app (a WebView of the student site) without Android Studio or Gradle,
# with Ubuntu's own Android tools:
#   apt-get install -y android-sdk-platform-23 aapt apksigner dalvik-exchange zipalign
#
#   Usage: bash apps/android/build.sh [out.apk]
#   SITE_URL   site to open          (default https://mamanpapeli.ir/)
#   VERSION    version name          (default 1.0.<git commit count>)
#   KEYSTORE   signing key           (default ~/.mamanpapeli/android.keystore; made on first run)
#
# Keep the keystore (and its .pass file) safe: every later version must be signed with the same key,
# or phones refuse to update and the app has to be uninstalled first.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
OUT=${1:-$HERE/build/mamanpapeli.apk}
SITE_URL=${SITE_URL:-https://mamanpapeli.ir/}
HOST=$(printf '%s' "$SITE_URL" | sed -E 's#^https://([^/:]+).*#\1#; s#^www\.##')
CODE=$(git -C "$HERE" rev-list --count HEAD 2>/dev/null || echo 1)
VERSION=${VERSION:-1.0.$CODE}
KEYSTORE=${KEYSTORE:-$HOME/.mamanpapeli/android.keystore}
SDK=/usr/lib/android-sdk
JAR=$(ls -d $SDK/platforms/android-*/android.jar | sort -V | tail -1)
BT=$(ls -d $SDK/build-tools/*/ | sort -V | tail -1)

for t in "$JAR" "$BT/aapt2" "$BT/dx" "$BT/zipalign" "$BT/apksigner"; do
  [ -e "$t" ] || { echo "missing $t — apt-get install -y android-sdk-platform-23 aapt apksigner dalvik-exchange zipalign" >&2; exit 1; }
done

W=$(mktemp -d)
trap 'rm -rf "$W"' EXIT
mkdir -p "$W/gen/ir/mamanpapli/student" "$W/classes" "$W/res"

# manifest + settings for this build
sed "s#__HOST__#$HOST#g" "$HERE/AndroidManifest.xml" > "$W/AndroidManifest.xml"
cat > "$W/gen/ir/mamanpapli/student/Config.java" <<J
package ir.mamanpapli.student;
final class Config {
    static final String URL = "$SITE_URL";
    static final String HOST = "$HOST";
    static final String VERSION = "$VERSION";
}
J

# resources → base apk
"$BT/aapt2" compile --dir "$HERE/res" -o "$W/res.zip"
"$BT/aapt2" link -o "$W/base.apk" -I "$JAR" --manifest "$W/AndroidManifest.xml" \
  --min-sdk-version 21 --target-sdk-version 34 --version-code "$CODE" --version-name "$VERSION" \
  --java "$W/gen" --auto-add-overlay "$W/res.zip"

# code → classes.dex (dx reads Java 8 class files; the code has no lambdas)
javac -nowarn -Xlint:-options --release 8 -classpath "$JAR" -d "$W/classes" $(find "$HERE/src" "$W/gen" -name '*.java')
"$BT/dx" --dex --min-sdk-version=21 --output="$W/classes.dex" "$W/classes"
(cd "$W" && cp base.apk unsigned.apk && zip -qj unsigned.apk classes.dex)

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
"$BT/zipalign" -f -p 4 "$W/unsigned.apk" "$W/aligned.apk"
"$BT/apksigner" sign --ks "$KEYSTORE" --ks-pass "file:$KEYSTORE.pass" --ks-key-alias mamanpapeli --out "$OUT" "$W/aligned.apk"
rm -f "$OUT.idsig"
"$BT/apksigner" verify "$OUT"
echo "built $OUT ($VERSION, $(du -k "$OUT" | cut -f1) KB) → $SITE_URL"
