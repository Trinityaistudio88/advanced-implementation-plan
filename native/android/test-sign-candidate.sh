#!/usr/bin/env bash
# Isolated contract fixture. No real APK, signing keys or SDK operations.
set -euo pipefail
source_script="$(pwd)/native/android/sign-candidate.sh"
root="$(mktemp -d)"
trap 'rm -rf "$root"' EXIT
cd "$root"
export ANDROID_HOME="$root/sdk"
mkdir -p "$ANDROID_HOME/build-tools/35.0.0" native/android/app/build/outputs/apk/release
printf 'fixture' > native/android/app/build/outputs/apk/release/app-release-unsigned.apk
cat > "$ANDROID_HOME/build-tools/35.0.0/zipalign" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
if [[ "$1" = -f ]]; then cp "${@: -2:1}" "${@: -1}"; else test "$1" = -c; fi
EOF
cat > "$ANDROID_HOME/build-tools/35.0.0/apksigner" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
if [[ "$1" = sign ]]; then
  cp "${@: -1}" "${@: -2:1}"
elif [[ "$1" = verify ]]; then
  printf 'Signer #1 certificate SHA-256 digest: %s\n' "$FIXTURE_CERT"
else
  exit 1
fi
EOF
chmod +x "$ANDROID_HOME/build-tools/35.0.0/"*
export JARVIS_ANDROID_KEYSTORE_B64=Zml4dHVyZQ==
export JARVIS_ANDROID_STORE_PASSWORD=fixture JARVIS_ANDROID_KEY_PASSWORD=fixture JARVIS_ANDROID_KEY_ALIAS=fixture
export GITHUB_SHA="$(printf '%040d' 1)"
export JARVIS_ANDROID_CERT_SHA256="$(printf '%064d' 1)"
export FIXTURE_CERT="$(printf '%064d' 2)"
if bash "$source_script"; then echo 'Mismatch accepted'; exit 1; fi
test ! -e dist-android-candidate
export FIXTURE_CERT="$JARVIS_ANDROID_CERT_SHA256"
bash "$source_script"
test -s dist-android-candidate/jarvis.apk
grep -q 'SIGNED_CANDIDATE_NOT_PHYSICALLY_CERTIFIED' dist-android-candidate/evidence.txt
(cd dist-android-candidate && sha256sum -c SHA256SUMS)
echo 'Signing gate contract fixture passed; no real key used.'
