#!/bin/sh
# Encrypted database backup. Run from backend/contabo, for example nightly from cron:
#   BACKUP_PASSPHRASE_FILE=/root/.trinity-backup-key ./backup.sh /var/backups/trinity
# PG_DUMP can be overridden for a database that is not in Docker Compose.
set -eu
umask 077
: "${BACKUP_PASSPHRASE_FILE:?set it to a file holding the backup passphrase}"
dir=${1:?usage: backup.sh <directory>}
keep=${BACKUP_KEEP:-14}
mkdir -p "$dir"
out="$dir/trinity-$(date -u +%Y%m%dT%H%M%SZ).dump.gpg"
dump=${PG_DUMP:-docker compose exec -T database pg_dump -U trinity_one_owner}
# Written to a temporary name, so a failed dump never looks like a backup.
trap 'rm -f "$out.part" "$out.plain"' EXIT
$dump -Fc -d trinity_one >"$out.plain"
gpg --batch --quiet --symmetric --cipher-algo AES256 --pinentry-mode loopback \
  --passphrase-file "$BACKUP_PASSPHRASE_FILE" -o "$out.part" "$out.plain"
mv "$out.part" "$out"
ls -1t "$dir"/trinity-*.dump.gpg | tail -n +"$((keep + 1))" | xargs -r rm -f
echo "$out"
