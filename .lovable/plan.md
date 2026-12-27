# TRINITY ONE — Phase 2, then Phase 3A

One plan in two stages. Stage 1 finishes the product experience inside the current demonstration app. Stage 2 puts real accounts, licenses and payment verification behind it. Nothing is rebuilt: both stages extend the existing screens, rules and service layer.

## Where the app stands today (checked in the code)

- 18 screens, five main destinations, English and Spanish, all data fictional and kept in the browser.
- Plan levels and their 20 features live in one table; prices ($19 / $49 / $99) live in one place. There is no upgrade-difference pricing, no enhancement pack, no checkout.
- The orb has 12 states; Phase 2 asks for 14.
- Memory records have two statuses (confirmed, inferred); Phase 2 asks for six kinds of origin.
- Insights offer approve, dismiss, postpone; Phase 2 asks for eight actions and twelve categories.
- No backend exists yet: no sign-in, no database, no payment connection.

## Stage 1 — Phase 2: product excellence and commercial demonstration

Built in this order, each step leaving the app working.

1. **Audit and inventory.** Walk every screen and control, list duplicates, dead buttons and hard-coded text, and fix them before adding anything.
2. **Shared building blocks.** One set of sheets, drawers, confirmation dialogs, receipts, empty/loading/error states and plan cards, replacing per-screen variants.
3. **Orb.** Extend to the 14 named states (adds Processing, Generating, Planning, Disconnected, Error; keeps existing ones), each visibly distinct, with spoken status for screen readers and a lighter mode for slow devices. "Completed" always carries the demonstration label.
4. **Personalization.** Customer picks several objectives from the twelve listed. One central model turns objectives into Home priorities, first actions, suggested connections, routine templates, notification categories and the recommended plan.
5. **Calibration.** Optional seven-question quick start with Answer now / Skip / Later / Update; adds briefing times, working schedule, "never do without asking" and learning preferences to the assistant profile. Each answer changes real behavior in the app.
6. **Learning journey.** Six milestones computed from what the customer has actually set up (no scores or percentages), with dismissible next-step suggestions.
7. **Personal Brain.** Search, filters, six origin types, sensitivity labels, recently updated and archived views, a detail drawer with source and "Why does Trinity remember this?", and correct / move-to-workspace actions.
8. **Proactive center.** Twelve categories, urgency, and the full action set (accept, dismiss, snooze, review, ask Trinity, make a task, make a routine, change preferences). Quiet hours and frequency limits are enforced.
9. **Workspaces.** Refined switcher; "Switch to my business workspace" works from the conversation; each workspace keeps its own goals, tasks, memory, routines and insights.
10. **Smart commands.** One command center (search, suggested, recent, favorites, categories) with a preview showing what it will do and what approval it needs. All twelve commands run through one shared action model.
11. **Action lifecycle.** Twelve states from Draft to Completed and verified, with a timeline showing intent, current step, approval, receipt, failure and next step.
12. **Pricing engine.** One place that calculates every offer: Essential to Pro $30, Essential to Omni $80, Pro to Omni $50, Omni shows no upgrade. Currency formatting prepared for other currencies.
13. **Contextual offers.** Plan recommendation based on objectives for new customers; Pro or Omni offered only where the customer hits a relevant limit; never inside a conversation; never a level already owned.
14. **QuickStart Automation Pack ($9).** Detail page, twelve template categories, preview, owned status, install-a-template demonstration, no purchase button once owned, easy decline.
15. **Demonstration checkout.** Ten steps from plan choice to onboarding, with every payment and license state shown and labelled as a demonstration. No card fields.
16. **License center and install.** Plan, entitlements, demonstration license ID, purchases, owned packs, devices, recovery, accurate Android and iPhone guidance.
17. **Activation checklist and "Make Trinity more useful".** Required versus optional setup; next suggestion is a useful setup step, not a purchase.
18. **System health.** Clear status per area, recovery history, and controls for fallback, usage and spending limits, retries and failure notices.
19. **Settings.** Simple level (eight items) with advanced settings behind progressive disclosure.
20. **Event layer.** Privacy-safe product and lifecycle events recorded locally and marked as simulation; no conversation or memory content.
21. **Verification.** Customers A–J from the document run in the browser, plus keyboard, light mode, reduced motion, Spanish on a small phone. Final report in the 18 sections the document asks for, with evidence and no score.

## Stage 2 — Phase 3A: real accounts, licenses and payment verification

Starts only after Stage 1 is approved in the preview.

1. **Turn on Lovable Cloud** and keep the demonstration environment separate from real customer data.
2. **Sign-in.** Passwordless email, verification, recovery, sign-out, session list.
3. **Records.** Customers, linked outside identities, workspaces (exactly one primary per customer, enforced), memberships, catalog and prices, orders and items, licenses, entitlements, devices, activation records, payment events, license history, outgoing-event queue, delivery history, reconciliation records, audit log. Purchase history is never edited or deleted; current access is calculated from it.
4. **Isolation.** Each customer sees only their own workspace; nobody can grant themselves a level, edit a payment or exceed device limits. Tested with two unrelated accounts.
5. **Catalog.** Seven products (TRI-ESSENTIAL, TRI-PRO, TRI-OMNI, three upgrades, TRI-PACK-QUICKSTART). GoHighLevel and Stripe identifiers stay empty until you provide the real ones.
6. **Provisioning engine.** One service that takes a verified payment, finds or creates the customer and primary workspace, applies entitlements and records evidence. Ten copies of the same notification produce one fulfillment.
7. **Entitlements from the server.** The 16 feature keys in the document mapped to the three levels; every protected operation re-checks sign-in, customer status, workspace, entitlement and limits. The app shows what the server returns.
8. **Activation.** Single-use, short-lived, hashed activation claims that still require signing in as the intended email; resend and recovery without creating a second workspace.
9. **Upgrades and the pack.** Server-issued upgrade quotes tied to the customer and current license; invalid combinations go to an exception queue, never silently dropped or granted.
10. **Refunds and disputes.** Access recalculated from history (refunded upgrade falls back to the base level; refunded pack removes only the pack); memory is never erased by a suspension.
11. **Devices.** Limits of 2 / 3 / 5, adjustable; view, remove, replace, revoke.
12. **Incoming notifications.** GoHighLevel purchase notification and Stripe events, each verified before anything is processed.
13. **Outgoing events to GoHighLevel.** Twelve lifecycle events through a durable queue with retries; commercial details only, never memory or conversations.
14. **Reconciliation.** An hourly check that finds and repairs safe mismatches and routes unclear ones to the exception queue. It runs only once the app is published.
15. **Owner console.** Private, role-protected: counts, licenses by level, pending activations, failures, exceptions, audit history, and logged actions (inspect, resend, retry, revoke, review).
16. **Tests and handoff.** The 25 acceptance scenarios, each actually executed, and the GoHighLevel commissioning document for Phase 3B.

### What Stage 2 needs from you

- Stripe test keys and the webhook signing secret for the account GoHighLevel charges through.
- GoHighLevel access token, location ID and the workflow addresses that send the activation emails.
- The email address of the owner who gets the console.

Without these, everything is built and tested against signed test notifications and left in a safe test state, with each missing item reported as a blocker. Nothing will be described as live or production-ready until real end-to-end tests pass.

## Technical details

- Stage 1 stays in `src/domain` (pure rules + tests), `src/services/contracts.ts` and `src/services/demo`; screens keep calling `services` only. New domain modules: `personalization.ts`, `pricing.ts` (Product, Price, Offer, Order, UpgradeCredit, EnhancementPack), `actions.ts` (lifecycle state machine), `journey.ts`, `lifecycle.ts`, `events.ts`. New services: pricing, checkout, commands, execution, recovery, analytics. `STATE_VERSION` goes to 2 with a migration of stored demo data.
- `MemoryRecord` gains provenance, sensitivity, consent, retention and review status; `ProactiveInsight` gains category, urgency and snooze; `PULSE_STATES` grows to 14 with old names mapped.
- New routes: `/commands`, `/checkout`, `/enhancements/quickstart`, `/license` (split from `/plans`), `/journey`. All text through `t()` with Spanish entries.
- Tests: upgrade prices (30 / 80 / 50, none for Omni), duplicate pack purchase blocked, offer relevance per level, quiet hours suppress insights, lifecycle transitions, journey milestones.
- Stage 2: migrations with grants, row-level security and a unique index on primary workspace per customer; roles in a separate `user_roles` table. Provisioning as a single database transaction keyed on the external event ID. Webhooks under `src/routes/api/public/` (Stripe signature over the raw body; shared-secret check for GoHighLevel); customer endpoints as authenticated server functions and `/api/me/*`, `/api/licenses/claim`, `/api/billing/upgrade-quote` routes. Outbox delivery and reconciliation as App Workflows (hourly). Secrets stored in project secrets, never in code.
- The current `FEATURES` table is extended to the document's 16 keys with existing keys kept as aliases, so the demo adapter and the Cloud adapter read the same rules. A `src/services/cloud` adapter replaces the demo one for signed-in customers; the demo stays reachable and labelled.

## Not included

- Phase 3B (setting up the workflows inside GoHighLevel itself).
- Real AI replies, real connections to calendars or email, native Android or iPhone builds.
- Issuing refunds; only reacting to refunds Stripe reports.
