# Connecting the web app to the backend

## Quick install (Ubuntu or Debian server, for example Contabo)

1. Point a DNS A record, such as `api.yourdomain.com`, at the server's IP address.
2. Sign in to the server and run:

```sh
curl -fsSLo install.sh https://raw.githubusercontent.com/Trinityaistudio88/advanced-implementation-plan/main/backend/contabo/install.sh
bash install.sh api.yourdomain.com you@yourdomain.com
```

3. Set `TRINITY_API_URL=https://api.yourdomain.com` in the web app.

Run the same two commands again to update. It does not set up email delivery or payments.

## A private copy for your own assistant

This installs a second engine with its own folder, containers, database, secrets, port (8186) and
backups. Customers and their data stay on the first one.

```sh
TRINITY_PRIVATE=1 bash install.sh brain.yourdomain.com you@yourdomain.com
```

It opens one account for your address and creates `TRINITY_OWNER_LINK_TOKEN`. Your assistant's server
sends it as a bearer token. It can read status and the AI model list, and read, send and delete that
account's conversations. Every other route refuses it. To replace a leaked token, clear the line in
`.env`, run the installer again and update the assistant.

Allow about 3 GB of free memory when both engines share a server. If a web server already runs there,
the installer leaves it alone and tells you which local port to forward to.

## By hand

1. Run `backend/contabo` on your server with Docker Compose and put HTTPS in front of it.
2. In the web app's server settings set `TRINITY_API_URL=https://<backend-host>`. The browser only ever calls `/v1/*` on the app's own address.
3. On the backend set `PUBLIC_APP_URL` to the web app's address, plus the email delivery and model settings in `.env.example`.
4. Sign in under Actions → Live workspace.

The published app uses `https://api.trinityai.studio` unless `TRINITY_API_URL` says otherwise. Development builds have no default. Without a session, the app stays in demonstration mode.

## What is live after sign-in

Chat, personal memory (add, edit, delete), tasks and goals (add, complete), emergency pause, sign-out, plan tier, specialist missions, routines, provider keys and document intelligence (the last three under Actions).

## Not connected

Other screens have no backend yet. On a signed-in account they start empty and refuse actions rather than simulating them. Account data is never written to browser storage. Chat keeps history only for the current page session.

## Host the web app on your own server

This removes the Lovable badge and uses your own domain. From `backend/contabo` on the server:

```sh
git -C /opt/trinity-one pull
bash web.sh app.yourdomain.com https://api.yourdomain.com
```

The script keeps a copy of `.env` and prints the Caddy lines to add. Afterwards sign-in works only
on the new address; install links and the Google redirect address (if used) move with it.
