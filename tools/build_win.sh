#!/usr/bin/env bash
# Builds, tests and signs the APK on Windows (Git Bash) with no Android SDK / Gradle / WSL:
# the same steps as build_apk.sh, with the tools kept in .build-cache/ (docs/HANDOFF.md, 7e).
#
#   tools/build_win.sh            # test + build -> dist/rfid-tem-check-<version>.apk
#   tools/build_win.sh test       # compile + JUnit only
#
# Needs in .build-cache/: a JDK 17 (jdk17-tmp/jdk-*/), android-34.jar, aapt2/aapt2.exe,
# r8-*.jar, apksig-*.jar, zxing-core-*.jar, junit, hamcrest, kxml2, json jars; and the release
# key in signing/rfidtag-release.jks (never create a new one: updates would not install).
# Extra JUnit system properties: TEST_OPTS="-Drfid.xlsx=C:/path/file.xlsx" tools/build_win.sh test
set -euo pipefail
cd "$(dirname "$0")/.."

# One place for the version: build_apk.sh (app/build.gradle must match, checked below).
VERSION_NAME=$(sed -n 's/^VERSION_NAME="\(.*\)"/\1/p' build_apk.sh)
VERSION_CODE=$(sed -n 's/^VERSION_CODE=\(.*\)/\1/p' build_apk.sh)
grep -q "versionCode $VERSION_CODE\$" app/build.gradle && grep -q "versionName '$VERSION_NAME'" app/build.gradle \
  || { echo "version in app/build.gradle differs from build_apk.sh ($VERSION_NAME / $VERSION_CODE)"; exit 1; }
MIN_SDK=21
TARGET_SDK=34
PACKAGE="com.buymed.rfidtag"
RELEASE_CERT="2441b37448f4140b586aa1d310040706c08a257882416c87c0083da85fc5fad3"

C=.build-cache
JDK=$(ls -d $C/jdk17-tmp/jdk-*/ | head -1)
J="${JDK}bin"
ANDROID_JAR="$C/android-$TARGET_SDK.jar"
ZXING=$(ls $C/zxing-core-*.jar | head -1)
R8=$(ls $C/r8-*.jar | head -1)
APKSIG=$(ls $C/apksig-*.jar | head -1)
TEST_CP="$C/junit-4.13.2.jar;$C/hamcrest-core-1.3.jar;$C/kxml2-2.3.0.jar;$C/json-20240303.jar"
OUT=build/win
rm -rf "$OUT" && mkdir -p "$OUT"/{gen,classes,test,dex,manifest} dist

# ---- 1. resources -------------------------------------------------------------------------
sed "s|<manifest xmlns:android=\"http://schemas.android.com/apk/res/android\">|<manifest xmlns:android=\"http://schemas.android.com/apk/res/android\" package=\"$PACKAGE\">|" \
  app/src/main/AndroidManifest.xml > "$OUT/manifest/AndroidManifest.xml"
# web/data is a second assets folder: no-rfid.json, the list both apps read (NoTagStore).
echo ">> aapt2"
$C/aapt2/aapt2.exe compile --dir app/src/main/res -o "$OUT/res.zip"
$C/aapt2/aapt2.exe link -o "$OUT/app.apk" -I "$ANDROID_JAR" --manifest "$OUT/manifest/AndroidManifest.xml" \
  --min-sdk-version $MIN_SDK --target-sdk-version $TARGET_SDK \
  --version-code "$VERSION_CODE" --version-name "$VERSION_NAME" \
  -A app/src/main/assets -A web/data -0 dat --java "$OUT/gen" "$OUT/res.zip"

# ---- 2. compile, no invokedynamic (the Linux script dexes with dx, which cannot take it) --
echo ">> javac"
find app/src/main/java "$OUT/gen" -name '*.java' > "$OUT/sources.txt"
"$J/javac" -nowarn -Xlint:-options -encoding UTF-8 -source 8 -target 8 \
  -bootclasspath "$ANDROID_JAR" -classpath "$ZXING" -d "$OUT/classes" @"$OUT/sources.txt"
if find "$OUT/classes" -name '*.class' -print0 | xargs -0 "$J/javap" -c -p 2>/dev/null | grep -q invokedynamic; then
  echo "invokedynamic found: a lambda, method reference or string concat slipped in"; exit 1
fi
[ -f "$OUT/classes/com/buymed/rfidtag/BuiltinKeys.class" ] \
  && echo "   BuiltinKeys present: this APK may carry the Nextwaves key; publish only with tools/publish_apk.mjs" \
  || echo "   no BuiltinKeys: the APK has no built-in Nextwaves key"

# ---- 3. unit tests (android.jar last: its org.json / xmlpull are stubs) -------------------
echo ">> junit"
"$J/javac" -nowarn -encoding UTF-8 -d "$OUT/test" -cp "$OUT/classes;$TEST_CP;$ANDROID_JAR" \
  app/src/test/java/com/buymed/rfidtag/*.java
TESTS=$(cd app/src/test/java && ls com/buymed/rfidtag/*Test.java | sed 's|/|.|g; s|\.java$||' | tr '\n' ' ')
"$J/java" ${TEST_OPTS:-} -cp "$OUT/test;$OUT/classes;$TEST_CP;$ANDROID_JAR" org.junit.runner.JUnitCore $TESTS
[ "${1:-}" = "test" ] && exit 0

# ---- 4. dex, package, sign ----------------------------------------------------------------
echo ">> d8"
"$J/jar" cf "$OUT/classes.jar" -C "$OUT/classes" .
"$J/java" -cp "$R8" com.android.tools.r8.D8 --release --min-api $MIN_SDK --lib "$ANDROID_JAR" \
  --output "$OUT/dex" "$OUT/classes.jar" "$ZXING"

KEYSTORE="${KEYSTORE:-signing/rfidtag-release.jks}"
[ -f "$KEYSTORE" ] || { echo "missing $KEYSTORE: copy the release key there (do not create a new one)"; exit 1; }
APK="dist/rfid-tem-check-$VERSION_NAME.apk"
echo ">> sign"
"$J/java" -cp "$APKSIG" tools/ApkSign.java "$OUT/app.apk" "$OUT/dex/classes.dex" "$APK" \
  "$KEYSTORE" "${KS_PASS:-rfidtag123}" "${KEY_ALIAS:-rfidtag}" "$RELEASE_CERT"
$C/aapt2/aapt2.exe dump badging "$APK" | head -3
echo ">> OK: $APK"
