#!/usr/bin/env bash
# Serve the web app from this server: bash web.sh app.yourdomain.com https://api.yourdomain.com
set -euo pipefail
cd "$(dirname "$0")"
app=${1:?usage: bash web.sh <app-domain> <api-address>}
api=${2:?usage: bash web.sh <app-domain> <api-address>}
[[ $app =~ ^[a-z0-9.-]+\.[a-z]{2,}$ ]] || { echo "Not a domain: $app" >&2; exit 2; }
[[ $api =~ ^https://[a-z0-9.-]+$ ]] || { echo "The API address must be https://host" >&2; exit 2; }
[[ -f .env ]] || { echo "No .env here: run the server install first." >&2; exit 1; }

cp -p .env ".env.before-web"
set_env() {
  grep -v "^$1=" .env > .env.new || true
  printf '%s=%s\n' "$1" "$2" >> .env.new
  cat .env.new > .env && rm .env.new
}
set_env COMPOSE_PROFILES web
set_env TRINITY_API_URL "$api"
docker compose up -d --build web
for _ in $(seq 30); do
  curl -fsS -o /dev/null "http://127.0.0.1:8190/offer" && break
  sleep 2
done
curl -fsS -o /dev/null "http://127.0.0.1:8190/offer" || { echo "The web app did not start: docker compose logs web" >&2; exit 1; }

# The server accepts sign-in from one address only, so this moves it to the new one.
set_env PUBLIC_APP_URL "https://$app"
docker compose up -d

cat <<TEXT
The web app is running on 127.0.0.1:8190.
1. Point $app at this server (DNS A record).
2. Add this to your Caddyfile, with the same "bind" line as your API block if it has one:

$app {
    reverse_proxy 127.0.0.1:8190
}

3. Reload Caddy, then open https://$app/offer
To go back: restore .env.before-web and run "docker compose up -d".
TEXT
