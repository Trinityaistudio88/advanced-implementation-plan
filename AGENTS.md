<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `get_connector_setup_url` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Project rules

- Screens call `services` from `src/services` only, never the store's `setState` directly — a production adapter must be able to replace `src/services/demo` without touching a screen.
- Business rules (tiers, approvals, pause, memory status, scope separation) live as pure functions in `src/domain`, with tests in `src/test` — the UI and the service adapters both read the same rule.
- Feature access is read from the `FEATURES` table in `src/domain/entitlements.ts` — one source of truth; hiding a control is not enforcement, the backend must re-check.
- Every record carries a `scope` (personal or a business id) and lists are filtered with `inScope` — personal and business data must never mix.
- Interface text is written in English through `t()` and translated in `src/i18n/es.ts`; sample data uses `{ en, es }` pairs — `src/test/i18n.test.ts` fails on a missing translation.
- Browser storage holds fictional demonstration data and preferences only; bump `STATE_VERSION` when the stored shape changes — no credentials or real customer data in the browser.
- One service worker, `public/sw.js`, for push notifications only: no `fetch` handler and no caching, so previews never go stale. `src/test/push.test.ts` enforces this.
