#!/usr/bin/env bash
# Build CapEdit.apk without Gradle — just aapt2 + javac + d8 + zipalign + apksigner.
#
# Needs:  JDK 17 (JAVA_HOME) and an Android SDK with platform android-34 and
#         build-tools 34.0.0  (ANDROID_HOME).
# Usage:  ./build_apk.sh            -> build/CapEdit.apk
set -euo pipefail
cd "$(dirname "$0")"

: "${JAVA_HOME:?set JAVA_HOME to a JDK 17}"
: "${ANDROID_HOME:?set ANDROID_HOME to your Android SDK}"
BT="$ANDROID_HOME/build-tools/34.0.0"
AJ="$ANDROID_HOME/platforms/android-34/android.jar"
export PATH="$JAVA_HOME/bin:$PATH"

rm -rf build assets
mkdir -p build/classes build/dex assets
mkdir -p assets/www
# the site lives at the repo root; copy everything the editor needs
for f in index.html app.js style.css config.js manifest.webmanifest sw.js rnnoise-sync.js privacy.html terms.html about.html; do
  [ -f "../$f" ] && cp "../$f" assets/www/
done
cp -r ../icons assets/www/ 2>/dev/null || true

echo "[1/6] resources"
"$BT/aapt2" compile --dir res -o build/res.zip
"$BT/aapt2" link -o build/base.apk -I "$AJ" --manifest AndroidManifest.xml -A assets \
  --min-sdk-version 24 --target-sdk-version 34 --version-code 4 --version-name 2.0 \
  -0 wasm -0 onnx -0 wav build/res.zip

echo "[2/6] java -> class"
javac -nowarn -source 8 -target 8 -bootclasspath "$AJ" -cp "$AJ" -d build/classes \
  java/app/capedit/editor/MainActivity.java

echo "[3/6] class -> dex"
"$BT/d8" -JXmx600m --lib "$AJ" --min-api 24 --output build/dex \
  $(find build/classes -name '*.class')

echo "[4/6] package"
zip -q -j build/base.apk build/dex/classes.dex

echo "[5/6] align"
"$BT/zipalign" -f -p 4 build/base.apk build/aligned.apk

echo "[6/6] sign"
# keep one stable signing key so later versions install over earlier ones
KS="capedit.keystore"
[ -f "$KS" ] || KS="build/capedit.keystore"
if [ ! -f "$KS" ]; then
  keytool -genkeypair -keystore "$KS" -storepass capedit -keypass capedit \
    -alias capedit -keyalg RSA -keysize 2048 -validity 10950 -dname "CN=CapEdit, O=CapEdit, C=IN"
fi
"$BT/apksigner" -JXmx350m sign --ks "$KS" --ks-pass pass:capedit \
  --key-pass pass:capedit --ks-key-alias capedit --out build/CapEdit.apk build/aligned.apk
"$BT/apksigner" -JXmx350m verify --print-certs build/CapEdit.apk | head -2
ls -lh build/CapEdit.apk
echo "done -> android/build/CapEdit.apk"
