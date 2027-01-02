#!/usr/bin/env bash
# One command to install or update the TRINITY ONE server on Ubuntu or Debian.
#   bash install.sh api.example.com you@example.com
# Safe to run again: secrets are kept, the database is backed up before an update.
set -euo pipefail

REPO=${TRINITY_REPO:-https://github.com/Trinityaistudio88/advanced-implementation-plan.git}
APP_URL=${TRINITY_APP_URL:-https://brightpath-feature-forge.lovable.app}
DIR=${TRINITY_DIR:-/opt/trinity-one}
PORT=8185
MARK="# trinity-one"

say() { printf '\n==> %s\n' "$*"; }
die() { printf 'STOPPED: %s\n' "$*" >&2; exit 1; }

domain=${1:-}
owner=${2:-}
[[ $domain =~ ^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$ ]] ||
  die "first argument must be your server's domain name, for example api.example.com"
[[ -z $owner || $owner =~ ^[^[:space:]@\']+@[^[:space:]@\']+\.[^[:space:]@\']+$ ]] ||
  die "second argument must be an email address"
[[ $(id -u) = 0 ]] || die "run this as root"
command -v apt-get >/dev/null || die "this installer supports Ubuntu and Debian only"

say "Installing what is needed"
apt-get update -qq
DEBIAN_FRONTEND=noninteractive apt-get install -y -qq git openssl curl gnupg ca-certificates >/dev/null
command -v docker >/dev/null || DEBIAN_FRONTEND=noninteractive apt-get install -y -qq docker.io >/dev/null
docker compose version >/dev/null 2>&1 ||
  DEBIAN_FRONTEND=noninteractive apt-get install -y -qq docker-compose-v2 >/dev/null ||
  die "install the Docker Compose plugin, then run this again"

say "Getting the code"
if [[ -d $DIR/.git ]]; then
  git -C "$DIR" pull -q --ff-only || die "$DIR has local changes; nothing was touched"
else
  git clone -q "$REPO" "$DIR"
fi
cd "$DIR/backend/contabo"

secret() { openssl rand -hex 32; }
value() { sed -n "s/^$1=//p" .env | tail -1; }
set_value() { # keeps whatever the owner already set
  [[ -n $(value "$1") ]] && return 0
  sed -i "/^$1=/d" .env
  printf '%s=%s\n' "$1" "$2" >>.env
}
umask 077
[[ -f .env ]] || cp .env.example .env
chmod 600 .env
say "Writing settings (secrets are created here and stay on this server)"
set_value TRINITY_ONE_DB_OWNER_PASSWORD "$(secret)"
set_value TRINITY_ONE_DB_APP_PASSWORD "$(secret)"
set_value TRINITY_ACCESS_KEY_SECRET "$(secret)"
set_value TRINITY_BYOK_VAULT_KEY "$(secret)"
set_value TRINITY_BROWSER_TOKEN "$(secret)"
set_value PUBLIC_APP_URL "$APP_URL"
sed -i '/^TRINITY_BYOK_MODELS_JSON={}$/d' .env
set_value TRINITY_BYOK_MODELS_JSON "'{\"anthropic\":[\"claude-sonnet-5-6\"]}'"

if [[ -z $(value TRINITY_INFERENCE_URL) && -t 0 ]]; then
  say "Your AI model (press Enter to skip and add it later)"
  read -rp "Chat completions URL (OpenAI-compatible, https://...): " url
  if [[ -n $url ]]; then
    read -rp "Model name: " model
    read -rsp "API key (hidden): " token
    echo
    [[ $url == https://* && -n $model && -n $token && "$url$model$token" != *\'* ]] ||
      die "the AI settings were not complete; run again to retry"
    set_value TRINITY_INFERENCE_URL "'$url'"
    set_value TRINITY_INFERENCE_MODEL "'$model'"
    set_value TRINITY_INFERENCE_TOKEN "'$token'"
  fi
fi

if [[ -z $(value GOOGLE_CLIENT_ID) && -t 0 ]]; then
  say "Gmail, Calendar and Drive (press Enter to skip)"
  echo "In Google Cloud, create an OAuth web client with this redirect address:"
  echo "  $APP_URL/v1/actions/oauth/callback"
  read -rp "Client ID: " gid
  if [[ -n $gid ]]; then
    read -rsp "Client secret (hidden): " gsecret
    echo
    [[ -n $gsecret && "$gid$gsecret" != *\'* ]] || die "the Google settings were not complete; run again to retry"
    set_value GOOGLE_CLIENT_ID "'$gid'"
    set_value GOOGLE_CLIENT_SECRET "'$gsecret'"
  fi
fi

if [[ -n $(docker compose ps -q database 2>/dev/null) ]]; then
  say "Backing up the database before updating"
  key=/root/.trinity-backup-key
  [[ -s $key ]] || secret >"$key"
  BACKUP_PASSPHRASE_FILE=$key bash ./backup.sh /var/backups/trinity
fi

say "Starting the server (the first time takes several minutes)"
docker compose up -d --build --force-recreate
for _ in $(seq 60); do
  curl -fsS "http://127.0.0.1:$PORT/health" >/dev/null 2>&1 && break
  sleep 5
done
curl -fsS "http://127.0.0.1:$PORT/health" >/dev/null ||
  die "the server did not start; see: cd $DIR/backend/contabo && docker compose logs api"
docker compose exec -T database sh /opt/trinity-one/upgrade.sh

say "Setting up HTTPS"
manual="point your web server for $domain at 127.0.0.1:$PORT with HTTPS"
if ! command -v caddy >/dev/null && [[ $(ss -ltn) =~ :(80|443)[[:space:]] ]]; then
  echo "Something already serves this machine, so it was left alone. To finish, $manual."
else
  command -v caddy >/dev/null ||
    DEBIAN_FRONTEND=noninteractive apt-get install -y -qq caddy >/dev/null
  file=/etc/caddy/Caddyfile
  if grep -q "$MARK" "$file" 2>/dev/null || grep -q '/usr/share/caddy' "$file" 2>/dev/null; then
    printf '%s\n%s {\n  reverse_proxy 127.0.0.1:%s\n}\n' "$MARK" "$domain" "$PORT" >"$file"
    chmod 644 "$file"
    systemctl reload caddy || systemctl restart caddy
    if command -v ufw >/dev/null && [[ $(ufw status) == *"Status: active"* ]]; then
      ufw allow 80/tcp >/dev/null && ufw allow 443/tcp >/dev/null
    fi
  else
    echo "You already have your own Caddy settings, so they were left alone. To finish, $manual."
  fi
fi

live=no
for _ in $(seq 12); do
  curl -fsS "https://$domain/health" >/dev/null 2>&1 && { live=yes; break; }
  sleep 5
done

if [[ -n $owner ]]; then
  say "Your top-tier access key for $owner"
  run=(docker compose run --rm -T api bun backend/contabo/access-admin.ts)
  "${run[@]}" grant "$owner" omni
  "${run[@]}" show "$owner"
fi

say "Done"
if [[ $live = yes ]]; then
  echo "Your server answers at https://$domain"
else
  echo "https://$domain does not answer yet. Check that the domain's A record points to this server."
fi
echo "Last step: send the web app builder this address: https://$domain (TRINITY_API_URL)."
echo "Keep a copy of $DIR/backend/contabo/.env and /root/.trinity-backup-key somewhere safe."
