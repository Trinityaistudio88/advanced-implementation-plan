#!/usr/bin/env bash
# Run using disposable files and a fixture dump; never touches production.
set -euo pipefail
root=$(mktemp -d)
trap 'rm -rf -- "$root"' EXIT
export GNUPGHOME="$root/gnupg"
mkdir -m 700 "$GNUPGHOME"
export BACKUP_PASSPHRASE_FILE="$root/passphrase"
printf '%s\n' 'disposable-ci-only-secret' > "$BACKUP_PASSPHRASE_FILE"
cat > "$root/dump" <<'EOF'
#!/bin/bash
printf '%s' 'fixture PostgreSQL archive'
if [[ ${FAIL_DUMP:-} == yes ]]; then exit 17; fi
EOF
chmod +x "$root/dump"
export PG_DUMP="$root/dump"
dir="$root/backups with spaces"
export BACKUP_KEEP=2
first=$(bash backup.sh "$dir")
test -f "$first"
test "$(gpg --batch --quiet --pinentry-mode loopback --passphrase-file "$BACKUP_PASSPHRASE_FILE" -d "$first")" = "fixture PostgreSQL archive"
if FAIL_DUMP=yes bash backup.sh "$dir"; then
  echo "Failed dump was published" >&2
  exit 1
fi
test "$(find "$dir" -type f | wc -l)" -eq 1
if BACKUP_KEEP=0 bash backup.sh "$dir"; then
  echo "Invalid retention was accepted" >&2
  exit 1
fi
bash backup.sh "$dir"
bash backup.sh "$dir"
test "$(find "$dir" -type f | wc -l)" -eq 2
test "$(find "$dir" -type f ! -name '*.dump.gpg' | wc -l)" -eq 0
echo "Backup encryption, recovery, failure cleanup and retention verified"
