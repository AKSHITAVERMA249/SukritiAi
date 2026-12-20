# Native speech dependencies are downloaded once, outside version control.
voice="${VOICE_DEPS:-$PWD/app/build/voice}"
mkdir -p "$voice"
fetch() {
  if [ ! -f "$voice/$1" ]; then curl --retry 3 -fsSL "$3" -o "$voice/$1.part"; mv "$voice/$1.part" "$voice/$1"; fi
  echo "$2  $voice/$1" | shasum -a 256 -c -
}
fetch hi.zip 7c50a10866889f0ac21d912c20537a055a597ed09fc1d3e5bcd798f9f0017e48 https://alphacephei.com/vosk/models/vosk-model-small-hi-0.22.zip
fetch vosk.aar e3b82bb877753569f5e5f007807e4bc6165c34ba04e772d1df93552af0d27ffa https://repo.maven.apache.org/maven2/com/alphacephei/vosk-android/0.3.47/vosk-android-0.3.47.aar
fetch jna.aar 3a03daf5a7212201c3a9b44f734dfc9babb3addcb5cbfa639f9f535e887925c0 https://repo.maven.apache.org/maven2/net/java/dev/jna/jna/5.13.0/jna-5.13.0.aar
mkdir -p "$out/assets"
cp "$voice/hi.zip" "$out/assets/hi.zip"
for dep in jna vosk; do
  unzip -p "$voice/$dep.aar" classes.jar > "$out/$dep.jar"
  for arch in arm64-v8a armeabi-v7a x86 x86_64; do
    mkdir -p "$out/lib/$arch"
    unzip -jq "$voice/$dep.aar" "jni/$arch/*.so" -d "$out/lib/$arch"
  done
done
