#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
out="${1:-build/JarvisCompanion.app}"
mkdir -p "$out"
sdk="$(xcrun --sdk iphonesimulator --show-sdk-path)"
arch="$(uname -m)"
xcrun --sdk iphonesimulator swiftc -swift-version 5 -parse-as-library \
  -target "$arch-apple-ios17.0-simulator" -sdk "$sdk" \
  JarvisCompanion.swift -o "$out/JarvisCompanion"
cp Info.plist "$out/Info.plist"
plutil -lint "$out/Info.plist"
codesign --force --sign - "$out"
codesign --verify "$out"
