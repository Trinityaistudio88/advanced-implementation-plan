#!/usr/bin/env bash
# Run from backend/contabo. No unencrypted dump is written to disk.
# BACKUP_PASSPHRASE_FILE=/root/.trinity-backup-key ./backup.sh /var/backups/trinity
# PG_DUMP may override the default docker compose command.
set -euo pipefail
export LC_ALL=C
umask 077
: "${BACKUP_PASSPHRASE_FILE:?set it to a file holding the backup passphrase}"
dir=${1:?usage: backup.sh <directory>}
keep=${BACKUP_KEEP:-14}
[[ $keep =~ ^[1-9][0-9]{0,3}$ ]] || { echo "Invalid BACKUP_KEEP" >&2; exit 2; }
[[ -s $BACKUP_PASSPHRASE_FILE ]] || { echo "Missing backup passphrase" >&2; exit 2; }
mkdir -p -- "$dir"
# mktemp provides a collision-resistant suffix even when backups start together.
part=$(mktemp "$dir/.trinity-$(date -u +%Y%m%dT%H%M%SZ)-XXXXXXXX")
out="$dir/${part##*/.}.dump.gpg"
trap 'rm -f -- "$part"' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
if [[ -n ${PG_DUMP:-} ]]; then
  read -r -a dump <<< "$PG_DUMP"
else
  dump=(docker compose exec -T database pg_dump -U trinity_one_owner)
fi
# pipefail ensures a partial stream from pg_dump never becomes a published backup.
"${dump[@]}" -Fc -d trinity_one |
  gpg --batch --yes --quiet --symmetric --cipher-algo AES256 --pinentry-mode loopback \
    --passphrase-file "$BACKUP_PASSPHRASE_FILE" -o "$part"
mv -- "$part" "$out"
# Names are timestamp-sortable; nullglob also handles an empty directory safely.
shopt -s nullglob
files=("$dir"/trinity-*.dump.gpg)
for ((i=0; i<${#files[@]}-keep; i++)); do
  rm -f -- "${files[i]}"
done
echo "$out"
