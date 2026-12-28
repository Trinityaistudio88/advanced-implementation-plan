# Disaster recovery

## Back up

`backup.sh` streams an AES-256 encrypted dump directly to disk, publishes it only if both dump and encryption succeed, and keeps the newest 14. Keep the passphrase file and
a copy of `.env` somewhere other than the server: without `TRINITY_BYOK_VAULT_KEY` the stored
connection tokens cannot be opened, and without the passphrase the backups cannot be read.

## Restore onto a new server

1. Put the repository and the saved `.env` in place.
2. `docker compose up -d database` (an empty volume creates the roles and schema).
3. Decrypt and load:

   ```bash
   set -o pipefail
   gpg --decrypt --pinentry-mode loopback --passphrase-file key trinity-DATE.dump.gpg |
     docker compose exec -T database pg_restore -U trinity_one_owner -d trinity_one --clean --if-exists --exit-on-error
   ```

4. Apply newer idempotent schema scripts with the authorized schema owner if the backup predates this release. Never reset the volume.
5. `docker compose up -d --build`, then check the Command Center shows every service running.

Work that was in flight when the server was lost is not repeated blindly: an action whose outcome
is unknown is shown for you to check.
