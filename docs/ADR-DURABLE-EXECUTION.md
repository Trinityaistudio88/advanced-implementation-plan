# ADR: durable execution stays on PostgreSQL

**Status:** accepted, 2026-12-28.

**Context.** Missions already run from a PostgreSQL queue with leases, attempts and recovery.
Actions need the same guarantees.

**Options.**

1. Temporal. Strong replay, timers and visibility. Cost: a server, its storage and SDK workers to
   operate, plus a second source of truth beside tenant tables protected by row-level security.
2. Extend the PostgreSQL pattern. No new infrastructure; state, permissions and evidence commit in
   one transaction. Cost: no workflow replay, hand-written recovery, polling latency.
3. Let each agent framework schedule itself. Rejected: several schedulers, and policy bypass.

**Decision.** Option 2. One queue per kind of work (mission tasks, actions), one shared tenant loop.

**Revisit when** workflows need long timers or signals across many steps, or polling all tenants
(O(workspaces) per cycle) becomes measurable load; index pending work before adopting anything.
