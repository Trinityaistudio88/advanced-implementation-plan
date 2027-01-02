# TRINITY ONE: connect my server and get ready to sell

Fill in the four blanks, then paste everything below the line into an AI assistant that can run
commands on your server (for example Claude Code on the server). You can also follow it by hand.
Never paste a password or API key into a chat: type secrets on the server when asked.

---

You are helping me put TRINITY ONE into service on my Contabo server. Work one step at a time,
show me each result, and stop at every step marked **ME**.

My details:

- Server domain: `api.____________`
- My email (owner account): `____________`
- Support email customers see: `____________`
- Web app: https://brightpath-feature-forge.lovable.app
- Code: https://github.com/Trinityaistudio88/advanced-implementation-plan (read
  `docs/BACKEND_CONNECTION.md`, `docs/ACCESS_KEYS.md` and `backend/contabo/README.md` first)

Rules:

- Do not edit code, turn off checks, or open port 8185 to the internet.
- Do not print `.env` or secrets. Do not delete data or volumes.
- If the server already runs other sites, leave their settings alone and ask me.
- Payments in this software are test mode only. Never put a live Stripe key on this server.

## 1. Check the server

Confirm Ubuntu or Debian, at least 4 GB of memory and 20 GB free disk, and list what already uses
ports 80 and 443.

## 2. Point the domain (**ME**)

Tell me the server's public IP. I add a DNS A record for my domain. Wait until it resolves.

## 3. Install

```sh
curl -fsSLo install.sh https://raw.githubusercontent.com/Trinityaistudio88/advanced-implementation-plan/main/backend/contabo/install.sh
bash install.sh MY_DOMAIN MY_EMAIL
```

I type the AI and Google values myself when it asks; each can be skipped and added later by running
it again. Then `curl -fsS https://MY_DOMAIN/health` must succeed.

## 4. Connect the web app (**ME**)

I send `https://MY_DOMAIN` to whoever maintains the web app, to set `TRINITY_API_URL` and publish.
Then I open the app and enter the access key the installer printed on the first screen.

## 5. AI answers (**ME** decides)

- Simplest: each customer connects their own AI in the app. Check that
  `TRINITY_BYOK_MODELS_JSON` in `.env` lists the models I allow.
- Or I sell my AI: set `TRINITY_INFERENCE_URL`, `TRINITY_INFERENCE_TOKEN`,
  `TRINITY_INFERENCE_MODEL`, `TRINITY_MANAGED_AI=true` and `TRINITY_STORE_URL` (my upgrade page).
  Check my model's price first: a $69 pack of 12M tokens breaks even at $5.75 per million.
  Apply changes with `docker compose up -d --force-recreate`, then ask one real question in the app.

## 6. Gmail, Calendar and Drive (optional, **ME**)

In Google Cloud: enable the Gmail, Calendar and Drive APIs, create an OAuth web client with
redirect `https://brightpath-feature-forge.lovable.app/v1/actions/oauth/callback`, and add testers.
Google must review the app before the public can connect, so do not promise this to buyers until it
is approved. Connect one test account and read one calendar event.

## 7. Safety net

Set `TRINITY_SUPPORT_EMAIL` in `.env`. Schedule a nightly encrypted backup:

```sh
(crontab -l 2>/dev/null; echo '15 3 * * * cd /opt/trinity-one/backend/contabo && BACKUP_PASSPHRASE_FILE=/root/.trinity-backup-key bash ./backup.sh /var/backups/trinity') | crontab -
```

Run it once now, and follow `backend/contabo/RECOVERY.md` to test a restore on a spare machine.
I copy `.env` and `/root/.trinity-backup-key` somewhere off the server. Add an uptime monitor on
`https://MY_DOMAIN/health`.

## 8. Email delivery (optional)

Needed for email sign-in links and for `send`. Set `AUTH_DELIVERY_URL` (an HTTPS endpoint I
control that sends mail) and `AUTH_DELIVERY_TOKEN`. It receives `kind: "access_key"` with `email`,
`accessKey`, `plan`, `installUrl`, or a sign-in request with `email` and `token`.
Without it, hand sales still work.

## 9. Take the first sale

I create a payment link in my own checkout (for example GoHighLevel): Essential $19, Pro $49,
Omni $99. After each payment, from `/opt/trinity-one/backend/contabo`:

```sh
docker compose run --rm api bun backend/contabo/access-admin.ts sell buyer@example.com pro
```

It prints a welcome message with the link and key in English and Spanish; I send it to the buyer.
Use `upgrade` for a higher plan and `end` after a refund.

## 10. Before selling to strangers (**ME**)

- [ ] Bought-it-myself rehearsal: sell to a second email of mine, install on a real iPhone and a
      real Android phone, enter the key, ask a question, try voice.
- [ ] Sales page states price, what each plan includes, refund policy, terms, privacy and support.
- [ ] I checked tax and business registration rules where I sell.
- [ ] Sales page does **not** promise multiple businesses, business intelligence or expanded
      autonomy: these are not built.
- [ ] Decide whether the GitHub repository stays public. The installer downloads it without a
      password, so making it private needs a deploy key first.

## What each plan may advertise

- **Essential $19:** assistant with text and voice, your own AI, personal memory and workspace,
  3 routines, everyday one-tap plays, 9 ready-made skills.
- **Pro $49:** all of Essential, plus business workspace, automations, approved actions, team
  missions, business plays, 18 skills.
- **Omni $99:** all of Pro, plus the advisor council, higher limits, AI routing and advanced
  orchestration, 24 skills.

Finish by giving me a table of each step: done, skipped or failed, with the evidence.
