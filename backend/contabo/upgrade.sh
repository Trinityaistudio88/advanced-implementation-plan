#!/bin/sh
# Brings an existing database up to the current schema. Safe to run again.
# The list of files is read from init.sh, so a new install and an upgrade cannot drift apart.
# schema.sql is skipped: it creates the first tables and runs only on an empty database.
set -eu
init=${1:-/docker-entrypoint-initdb.d/01-init.sh}
dir=${2:-/opt/trinity-one}
for f in $(grep -o '[a-z-]*schema\.sql' "$init"); do
  [ "$f" = schema.sql ] && continue
  echo "applying $f"
  PGOPTIONS="-c client_min_messages=warning" \
    psql -q -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" -f "$dir/$f"
done
echo "database is up to date"
