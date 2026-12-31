#!/usr/bin/env bash
# A candidate only: never publishes or deploys; secrets are scoped to this process.
set -euo pipefail
umask 077
: "${JARVIS_ANDROID_KEYSTORE_B64:?Missing release keystore}"
: "${JARVIS_ANDROID_STORE_PASSWORD:?Missing keystore password}"
: "${JARVIS_ANDROID_KEY_PASSWORD:?Missing signing key password}"
: "${JARVIS_ANDROID_KEY_ALIAS:?Missing signing key alias}"
: "${JARVIS_ANDROID_CERT_SHA256:?Missing independently verified certificate fingerprint}"
: "${ANDROID_HOME:?Missing Android SDK}"
: "${GITHUB_SHA:?Missing immutable build commit}"
[[ "$GITHUB_SHA" =~ ^[0-9a-f]{40}$ ]]
expected="$(printf '%s' "$JARVIS_ANDROID_CERT_SHA256" | tr '[:upper:]' '[:lower:]' | tr -d ':')"
[[ "$expected" =~ ^[0-9a-f]{64}$ ]]
tools="$ANDROID_HOME/build-tools/35.0.0"
unsigned="native/android/app/build/outputs/apk/release/app-release-unsigned.apk"
test -s "$unsigned"
temp="$(mktemp -d)"
trap 'rm -rf "$temp"' EXIT
printf '%s' "$JARVIS_ANDROID_KEYSTORE_B64" | base64 -d > "$temp/release.jks"
unset JARVIS_ANDROID_KEYSTORE_B64
"$tools/zipalign" -f -p 4 "$unsigned" "$temp/aligned.apk"
"$tools/apksigner" sign --ks "$temp/release.jks" \
  --ks-key-alias "$JARVIS_ANDROID_KEY_ALIAS" \
  --ks-pass env:JARVIS_ANDROID_STORE_PASSWORD --key-pass env:JARVIS_ANDROID_KEY_PASSWORD \
  --out "$temp/jarvis.apk" "$temp/aligned.apk"
unset JARVIS_ANDROID_STORE_PASSWORD JARVIS_ANDROID_KEY_PASSWORD
"$tools/zipalign" -c -p 4 "$temp/jarvis.apk"
"$tools/apksigner" verify --verbose --print-certs "$temp/jarvis.apk" > "$temp/cert.txt"
actual="$(sed -n 's/^Signer #1 certificate SHA-256 digest: //p' "$temp/cert.txt" | tr '[:upper:]' '[:lower:]')"
test "$actual" = "$expected"
test "$(grep -c '^Signer #[0-9]* certificate SHA-256 digest:' "$temp/cert.txt")" = 1
# No output until all verification succeeds.
mkdir dist-android-candidate
cp "$temp/jarvis.apk" dist-android-candidate/jarvis.apk
(
  cd dist-android-candidate
  sha256sum jarvis.apk > SHA256SUMS
  printf 'commit=%s\nsigner_sha256=%s\nstatus=SIGNED_CANDIDATE_NOT_PHYSICALLY_CERTIFIED\n' "$GITHUB_SHA" "$actual" > evidence.txt
)
