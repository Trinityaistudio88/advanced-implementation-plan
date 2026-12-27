# TRINITY ONE — Build Plan (first frontend release)

## Goal

Deliver the complete, navigable, mobile-first TRINITY ONE experience described in the Master Product Build Brief V1.0: every section (1–24) gets a working screen, with fictional data and a clearly labelled demonstration environment. Nothing simulated is presented as live.

## What you will get

- A premium dark interface in the Trinity brand (black, graphite, orange accent, Archivo / Inter / Cormorant Garamond).
- TRINITY PULSE, the living orange orb, with all 12 states and a tester panel to switch between them.
- An 8-screen onboarding that personalizes the whole app (assistant name, personality, interests, autonomy mode).
- Five main destinations: HOME, TODAY, ACTIONS, BRAIN, SETTINGS, plus secondary areas for workspaces, capabilities, connections, privacy, plans, system health, activity and notifications.
- English and Spanish, switchable at any time.
- Installable on a phone home screen (icon and app name only, no offline mode).
- A written handover report covering the 12 items requested in section 24.

## Build stages

The order follows section 23 of the brief. Each stage ends with a check in the running app on a phone-sized and a desktop-sized screen.

### Stage 1 — Foundation
1. Create the web app and the Trinity design tokens: colors, type scale, spacing, elevation, radii, borders, motion, focus states, breakpoints. Dark by default, light mode prepared through the same tokens.
2. Shared building blocks: surfaces, buttons, inputs, sheets, dialogs, status chips, "Demonstration" label, empty / loading / error / disconnected / permission-denied states.
3. Application shell: bottom navigation on phones (safe areas, large touch targets), adaptive sidebar with central workspace on desktop, secondary navigation menu, personal/business context switch, emergency pause control always reachable.
4. Localization layer with English and Spanish dictionaries.
5. Typed data models, demonstration service adapters and local demo storage (see Technical details).

### Stage 2 — TRINITY PULSE
6. Procedurally animated orb drawn on a canvas, with distinct motion, glow and particles for: idle, listening, understanding, thinking, researching, speaking, executing, awaiting approval, task completed, recovering, offline, connection required.
7. Reduced-motion version (static glow with state label) and a lighter rendering path for slower phones.
8. State tester panel available from Home and from Settings.

### Stage 3 — Onboarding
9. Welcome; Account and license (demonstration passwordless email, sign-in, license activation, access recovery, tier identification — all labelled demo); Name your assistant; Personality with the future tuning controls; Choose intelligence (provider cards with the six connection states, no credentials collected); Personalize your life; Autonomy mode; First successful experience.
10. Answers feed the profile, so the greeting, assistant name, dashboard and suggestions change accordingly.

### Stage 4 — Home command center
11. Greeting from the profile, the orb, assistant status, voice control (demo), text input, attachment and camera entry points, current context, provider status, suggested actions, recent conversations, priority insights.
12. Expanded conversation: streaming-style demo replies, action cards, research summaries, attachments, task previews, confirmation requests, completed receipts, follow-ups, history, response rating and correction. Every assistant reply is marked as simulated.

### Stage 5 — Today
13. Morning briefing, meetings, priorities, tasks, deadlines, routines, goals, business priorities, opportunities, activity done on the customer's behalf — all marked as sample content.
14. Proactive insight cards (what was noticed, why it matters, why now, suggested action, expected benefit, confidence, approval needed) with dismiss / postpone / approve; notification preferences and quiet hours.

### Stage 6 — Personal Brain
15. Eight memory categories with records that can be viewed, edited, confirmed, rejected, archived and deleted; each shows source, last updated, confidence, personal/business tag, and whether it is confirmed or inferred.
16. Learning activity feed, pending memory suggestions, the OBSERVE → LEARN cycle view, goal progress, recent corrections, knowledge freshness.
17. Controls: pause learning, disable categories, export data (real file download of the demo data), clear selected memories, delete everything.

### Stage 7 — Workspaces
18. Personal workspace: goals, habits, calendar, tasks, projects, relationships, important dates, travel, learning, documents, finances, notes — every category optional, items can be created, edited, completed, archived and reordered.
19. Business workspace: overview, profile, projects, goals, KPIs, customers, opportunities, tasks, meetings, communications, documents, marketing, recommendations, workflows, briefings; workspace selector for multiple businesses with data kept separate per business.

### Stage 8 — Actions and automations
20. Action center tabs: active, completed, pending approvals, scheduled, failed, paused, routines, templates, history.
21. Natural-language automation builder producing a structured preview (trigger, conditions, integrations, steps, outputs, schedule, permissions, estimated usage, approvals, error handling); edit, enable, disable, duplicate, delete; test mode that visibly runs nothing external.

### Stage 9 — Specialist intelligence
22. The 15 capabilities shown as skills Trinity activates when needed, each with description, availability, permissions, current activity, skills, tier entitlement and history; locked ones show a tasteful upgrade option.

### Stage 10 — Connections
23. Integration center by category (AI intelligence, productivity, communication, business, device and home) with permission explanation, state, capabilities, authorization method, reconnect and disconnect.
24. Provider configuration: simple mode and advanced mode (primary provider, preferred model, fallback, per-task preference, usage and spending limits).

### Stage 11 — Privacy and autonomy
25. Privacy center: permissions, connected apps, data categories, learning permissions, authorized routines, autonomy boundaries, pending approvals, action history, sessions and devices, emergency pause, export and deletion, account deletion.
26. Confirmation cards for sensitive actions stating action, destination, information shared, consequences and reversibility.

### Stage 12 — Plans and licenses
27. Plan comparison (Essential $19, Pro $49, Omni $99, shown as provisional one-time prices), current plan indicator, upgrade dialog, purchase history, license and device management, optional cloud services.
28. A demo tier switch that unlocks features instantly while keeping all data. No real payments.

### Stage 13 — System health and settings
29. Health view: assistant availability, integrations, workflows, providers, memory, last sync, pending reconnections, recovery activity with plain-language explanations, all labelled as simulated examples.
30. Settings with the 18 sections from the brief, each linking to its working screen.
31. Install and activation guide: web, home-screen install, Android, iPhone, license activation, account recovery, device compatibility — with honest "planned" states for native distribution.

### Stage 14 — Quality verification and handover
32. Walk every route on phone and desktop sizes; confirm no dead buttons, no broken links, both languages, reduced motion, keyboard access and focus visibility.
33. Automated tests for the rules that matter: tier entitlements, sensitive-action approval at every autonomy level, emergency pause, memory confirmed vs. inferred, business/personal data separation.
34. Handover report saved to your Files with the 12 items from section 24 (pages, feature status matrix, architecture, data models, backend contracts, simulated vs. functional, remaining production work, native requirements, limitations, test results, next stage).

## Rules applied everywhere

- A visible "Demonstration" marker on anything simulated; no fake success claims, no invented scores presented as measurements.
- No real credentials, payments or personal data are requested or stored.
- The customer name is never hard-coded; it comes from the profile created in onboarding.
- Sensitive actions always require approval, whatever the autonomy mode.

## Technical details

- Stack: Lovable web app (TanStack Start, React, TypeScript, Tailwind), one route per screen so navigation and deep links work; conversation state kept in a shared store so it survives navigation.
- Module layout under `src/`: `design-system`, `shell`, `navigation`, `auth`, `onboarding`, `assistant`, `pulse`, `personalization`, `brain`, `workspaces`, `automations`, `capabilities`, `integrations`, `licensing`, `notifications`, `privacy`, `security`, `health`, `services`, `i18n`, plus tests beside the logic they cover.
- Domain models (typed): Customer, AssistantProfile, Workspace, Business, CustomerPreferences, ProviderConnection, MemoryRecord, MemorySuggestion, Conversation, Task, Goal, ProactiveInsight, Automation, WorkflowExecution, ActionApproval, SpecialistCapability, IntegrationConnection, License, Entitlement, Device, Notification, RecoveryEvent, ActivityRecord.
- Service contracts: one interface per area (auth, license, assistant, memory, workspace, automation, integration, provider router, health, notifications). The first build ships a `demo` adapter for each; a production adapter can replace it without touching screens.
- Entitlements: a single table mapping features to tiers, read through one hook; the UI only reflects it, and the report documents that the future backend must enforce it independently.
- Demo persistence: browser storage for fictional data and UI preferences only, versioned, with a "reset demonstration" control. No backend is created in this release.
- Orb: canvas rendering with layered noise-driven shapes and particles, frame-rate capped, paused when off-screen, static fallback under `prefers-reduced-motion`.
- Installability: web manifest and icons only; no service worker, so previews never go stale.
- Fonts loaded as Archivo (800), Inter and Cormorant Garamond Italic.

## Optional ideas (not included unless you ask)

- Real assistant replies through Lovable AI instead of scripted demo replies.
- Real accounts and saved data through Lovable Cloud, so a customer's setup follows them across devices.
- A native phone app for the App Store and Google Play (the brief lists this as a future step).
- Offline mode for the installed app.
- Light mode switched on.
