#!/usr/bin/env bash
# Runs install.sh against stand-ins for apt, docker, curl and caddy. Needs root, touches only a temp folder.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
fail() { echo "FAILED: $*" >&2; exit 1; }

mkdir -p "$tmp/bin" "$tmp/source/backend/contabo"
cp "$here/.env.example" "$tmp/source/backend/contabo/"
git -C "$tmp/source" init -q
git -C "$tmp/source" add -A
git -C "$tmp/source" -c user.name=t -c user.email=t@example.com commit -qm fixture
printf '#!/bin/sh\necho "$PWD docker $*" >>"%s/calls"\n' "$tmp" >"$tmp/bin/docker"
for name in apt-get curl; do printf '#!/bin/sh\nexit 0\n' >"$tmp/bin/$name"; done
# An occupied port 443 means the installer must leave the machine's web server alone.
printf '#!/bin/sh\necho "LISTEN 0 1 0.0.0.0:443 x"\n' >"$tmp/bin/ss"
chmod +x "$tmp"/bin/*

run() { # private? dir args...
  local private=$1 dir=$2
  shift 2
  PATH="$tmp/bin:$PATH" TRINITY_PRIVATE=$private TRINITY_REPO="$tmp/source" TRINITY_DIR="$tmp/$dir" \
    bash "$here/install.sh" "$@" </dev/null
}
get() { sed -n "s/^$2=//p" "$tmp/$1/backend/contabo/.env"; }

run 1 brain brain.example.com Owner@Example.com >"$tmp/out"
[[ $(get brain COMPOSE_PROJECT_NAME) = trinity-private ]] || fail "private project name"
[[ $(get brain TRINITY_ONE_HOST_PORT) = 8186 ]] || fail "private port"
[[ $(get brain PUBLIC_APP_URL) = https://brain.example.com ]] || fail "private address"
[[ $(get brain TRINITY_OWNER_LINK_EMAIL) = owner@example.com ]] || fail "owner address"
token=$(get brain TRINITY_OWNER_LINK_TOKEN)
[[ $token =~ ^[a-f0-9]{64}$ ]] || fail "owner token"
! grep -q "$token" "$tmp/out" || fail "the token was printed"
grep -q "grant owner@example.com omni" "$tmp/calls" || fail "owner account"
! grep -q " show " "$tmp/calls" || fail "a private copy needs no access key"

run 1 brain brain.example.com owner@example.com >/dev/null
[[ $(get brain TRINITY_OWNER_LINK_TOKEN) = "$token" ]] || fail "a rerun changed the token"

run "" shop api.example.com owner@example.com >/dev/null
[[ -z $(get shop COMPOSE_PROJECT_NAME) ]] || fail "customer project name changed"
[[ $(get shop TRINITY_ONE_HOST_PORT) = 8185 ]] || fail "customer port changed"
[[ -z $(get shop TRINITY_OWNER_LINK_TOKEN) ]] || fail "the link opened on a customer server"

before=$(cat "$tmp/shop/backend/contabo/.env" "$tmp/brain/backend/contabo/.env")
! run 1 shop api.example.com owner@example.com >/dev/null 2>&1 || fail "private over customer"
! run "" brain brain.example.com owner@example.com >/dev/null 2>&1 || fail "customer over private"
! run 1 new brain.example.com >/dev/null 2>&1 || fail "private without an owner"
[[ $before = "$(cat "$tmp/shop/backend/contabo/.env" "$tmp/brain/backend/contabo/.env")" ]] ||
  fail "a refused run changed settings"
echo "install checks passed"
