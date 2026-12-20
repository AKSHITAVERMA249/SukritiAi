#!/bin/bash
set -eu
cd "$(dirname "$0")"
: "${ANDROID_JAR:?Set ANDROID_JAR to Android 35 android.jar}"
: "${BUILD_TOOLS:?Set BUILD_TOOLS to Android build-tools 35 folder}"
: "${TEST_KEY:?Set TEST_KEY to a private test keystore path outside the repo}"
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
source ./voice-deps.sh
src=app/src/main
mkdir -p "$out/classes" "$out/dex" "$out/gen" app/build
"$BUILD_TOOLS/aapt2" compile --dir "$src/res" -o "$out/res.zip"
"$BUILD_TOOLS/aapt2" link -I "$ANDROID_JAR" --manifest "$src/AndroidManifest.xml" --java "$out/gen" -A ../dist -o "$out/app.apk" "$out/res.zip"
javac -source 8 -target 8 -encoding UTF-8 -classpath "$ANDROID_JAR:$out/vosk.jar:$out/jna.jar" -d "$out/classes" "$src/java/com/smriti/elder/"*.java "$out/gen/com/smriti/elder/R.java"
jar cf "$out/classes.jar" -C "$out/classes" .
java -cp "$BUILD_TOOLS/lib/d8.jar" com.android.tools.r8.D8 --min-api 26 --lib "$ANDROID_JAR" --output "$out/dex" "$out/classes.jar" "$out/vosk.jar" "$out/jna.jar"
(cd "$out" && zip -q -r app.apk lib assets)
zip -qj "$out/app.apk" "$out/dex/classes.dex"
"$BUILD_TOOLS/zipalign" -f 4 "$out/app.apk" "$out/aligned.apk"
if [ ! -e "$TEST_KEY" ]; then
  keytool -genkeypair -keystore "$TEST_KEY" -storepass android -alias androiddebugkey -keypass android -keyalg RSA -keysize 2048 -validity 3650 -dname "CN=Sukriti Test"
fi
apk=app/build/Sukriti-Saathi-test.apk
java -jar "$BUILD_TOOLS/lib/apksigner.jar" sign --ks "$TEST_KEY" --ks-pass pass:android --out "$apk" "$out/aligned.apk"
java -jar "$BUILD_TOOLS/lib/apksigner.jar" verify --verbose "$apk"
