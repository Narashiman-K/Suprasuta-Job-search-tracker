#!/bin/bash
# Usage: build-app.sh <arm64|x64> <node-binary-path> <staged-app-dir> <output-dir> <version>
set -euo pipefail
ARCH=$1; NODE=$2; APP=$3; OUT=$4; VER=${5:-0.1.0}
B="$OUT/Suprasuta Job Search.app"; rm -rf "$B"; mkdir -p "$B/Contents/MacOS" "$B/Contents/Resources"
cp "$NODE" "$B/Contents/Resources/node"; chmod +x "$B/Contents/Resources/node"; cp -R "$APP" "$B/Contents/Resources/app"
cat > "$B/Contents/MacOS/SuprasutaJobSearch" <<'S'
#!/bin/bash
R="$(cd "$(dirname "$0")/../Resources" && pwd)"
exec "$R/node" "$R/app/helper/src/server.js"
S
chmod +x "$B/Contents/MacOS/SuprasutaJobSearch"
cat > "$B/Contents/Info.plist" <<P
<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd"><plist version="1.0"><dict>
<key>CFBundleName</key><string>Suprasuta Job Search</string><key>CFBundleDisplayName</key><string>Suprasuta Job Search</string>
<key>CFBundleIdentifier</key><string>app.suprasuta.jobsearch</string><key>CFBundleVersion</key><string>$VER</string><key>CFBundleShortVersionString</key><string>$VER</string>
<key>CFBundleExecutable</key><string>SuprasutaJobSearch</string><key>CFBundlePackageType</key><string>APPL</string><key>LSMinimumSystemVersion</key><string>12.0</string></dict></plist>
P
hdiutil create -volname "Suprasuta Job Search" -srcfolder "$B" -ov -format UDZO "$OUT/Suprasuta-Job-Search-$VER-mac-$ARCH.dmg"
