# Phase 10–11: paired device delivery and personal knowledge intelligence

## Device companion

Control → Secure device companion → name the intended device → create its one-time pairing code. The code expires after five minutes, is rotated atomically on use and never appears in a roster. The client uses a limited credential in memory for at most 24 hours, bounded by the issuing account session and workspace authorization. Closing the browser/terminal discards it; pair again when needed. Revoke the device from Control at any time, including while paused. Cancel pending requests separately. A device cannot invoke account APIs using this credential.

**Desktop:** from a trusted local checkout, run `bun scripts/companion.ts` on the target computer. Enter the exact trusted deployment HTTPS origin, then paste the code at the interactive prompt (not in command-line arguments or environment variables). Confirm pairing, check for requests, choose to accept/decline/skip individual items. The link launcher uses OS arguments without a shell; it requires an additional local confirmation. A successful launcher process start is not proof the browser displayed a page. Browser-only delivery also works on desktop.

**Mobile:** sign in to the authorized workspace in the target Android/iPhone browser, open Control, use “Use this browser as a companion,” enter a one-time code and confirm. Check for requests; accept or decline; an accepted link opens only through the local link control. No background location, microphone, accessibility, clipboard or screen permission is requested. This is a browser companion, not a signed Android/iOS native app.

**Sender:** select a paired device, enter a note or validated HTTPS URL, explicitly confirm. Requests expire after ten minutes; a request ID is idempotent. Pending requests can be cancelled. The receiver has to accept before any browser launch, and receipt status is only local acceptance/decline, not proof of external navigation or task completion. Revocation, workspace pause, license loss and session expiration stop future admission; previously accepted/disclosed information cannot be recalled. No general shell, arbitrary accessibility commands, remote keystrokes, capture, or file transfer is implemented.

The API accepts the narrow client endpoints only through the same trusted origin; credential is in the POST body, not URL or browser storage. No query string contains a pairing token. RLS isolates all durable records; quota limits bound owner-originated pairing and delivery. Device activity history is metadata-only and does not include payloads or credentials. Existing records are retained until workspace deletion; review retention before public commissioning.

## Personal intelligence

Pro/Omni: Library → Personal knowledge graph. Create personal memories with explicit consent in the existing Brain panel, link two notes with a typed relation (related, preference, supports, contradicts), and retrieve relevant notes using literal, bilingual normalized keywords, controlled concepts and one-hop graph expansion. Results show their match type and relationship provenance. Links contain only references; deleting a memory cascades its links. A result from the current memory list can be selected for the next AI request, following the existing five-note/10k-character explicit context policy. No inference occurs until the user submits an AI request subject to existing spending controls. Private workflow/sensitive/business memory is excluded. The graph is not a vector embedding model or general external-source search.

Overview → Personal intelligence briefing (Pro/Omni): upcoming personal tasks within 24 hours, overdue tasks and pending personal approvals are read from actual durable operations; review links lead to the existing task approval UI. This is a read-only briefing, not a scheduling or action execution authority.

## Qualification gate
- Device: pair, reuse a code (must fail), wrong tenant/other device request (must fail), pause, revoke, issuer logout, expiry, cancel, decline, accept once. Verify actual OS browser launch only after local confirmation.
- Knowledge: verify bilingual retrieval and relationship evidence, sensitive and workflow-private exclusion, tenant isolation, deletion cascade, plan gating, explicit context selection and no automatic model request.
- Run physical Android and iPhone browser tests plus Windows/macOS/Linux terminal and browser tests using an approved deployment. Record hardware, versions, date, commit, tester and observed result. CI fixtures are not physical certification. Signed native binaries, app-store/direct distribution, native visual control, local ML embeddings and external knowledge connectors are future qualification work.
