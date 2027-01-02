#!/usr/bin/env bash
set -euo pipefail
version=45.8.3
target=${1:-}
out=${2:-}
case "$target" in
  linux-x64|win32-x64|darwin-x64|darwin-arm64) ;;
  *) echo "Unsupported desktop target" >&2; exit 2 ;;
esac
test -n "$out"
test ! -e "$out"
mkdir -p "$out"
root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
archive="electron-v${version}-${target}.zip"
base="https://github.com/electron/electron/releases/download/v${version}"
curl --fail --silent --show-error --location --proto '=https' --proto-redir '=https' "$base/SHASUMS256.txt" -o "$tmp/checksums.txt"
curl --fail --silent --show-error --location --proto '=https' --proto-redir '=https' "$base/$archive" -o "$tmp/$archive"
awk -v name="$archive" '$2 == name && $1 ~ /^[a-fA-F0-9]+$/ && length($1) == 64 { print $1 "  " name; count++ } END { if (count != 1) exit 1 }' "$tmp/checksums.txt" > "$tmp/verified.txt"
(cd "$tmp" && sha256sum -c verified.txt)
unzip -q "$tmp/$archive" -d "$out"
if [[ "$target" == darwin-* ]]; then
  mv "$out/Electron.app" "$out/JARVIS.app"
  resources="$out/JARVIS.app/Contents/Resources"
elif [[ "$target" == win32-* ]]; then
  mv "$out/electron.exe" "$out/JARVIS.exe"
  resources="$out/resources"
else
  mv "$out/electron" "$out/jarvis"
  resources="$out/resources"
fi
test -d "$resources"
rm -f "$resources/default_app.asar"
mkdir -p "$resources/app"
cp "$root/native/desktop/package.json" "$root/native/desktop/main.cjs" "$root/native/desktop/policy.cjs" "$resources/app/"
cp "$root/public/icon-512.png" "$resources/app/icon.png"
printf '%s\n' "JARVIS desktop qualification only — Electron $version — $target"   "Unsigned; not a customer installer. No native file, microphone, camera, screen or device grants."   "The app loads the published workspace; sign in on each new process. Use a standard browser for connections, voice and downloads."   "Do not disable operating-system protections to open this candidate." > "$out/QUALIFICATION.txt"
