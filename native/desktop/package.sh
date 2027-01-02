#!/usr/bin/env bash
set -euo pipefail
version=45.8.3
target=${1:-}
out=${2:-}
case "$target" in
  darwin-arm64) digest="84f1ec67f762bcdefc201c230cbbf289259e9e095ff7327094f6a3c9776a9cb2" ;;
  darwin-x64) digest="f95e531c5e2c6ecc4f867b9b8f3e5d636115e4f4cd55b34acc74ff43e6119a5b" ;;
  linux-x64) digest="274b637d90afc70e027efac2423161769b4ccc953c3af248d0287af6e6fe5d4c" ;;
  win32-x64) digest="ecd177071a451c969516cc945187ea1c9dcd5c95804c852081e8d36a994c7600" ;;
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
echo "Downloading pinned Electron runtime: $archive"
curl --fail --silent --show-error --location --proto '=https' --proto-redir '=https' "$base/$archive" -o "$tmp/$archive"
printf '%s  %s\n' "$digest" "$archive" > "$tmp/verified.txt"
echo "Verifying pinned SHA-256 digest"
(cd "$tmp" && sha256sum -c verified.txt)
echo "Extracting verified runtime"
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
