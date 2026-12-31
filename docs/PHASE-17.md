# Phase 17 — companion decision notifications

The existing tenant-scoped private inbox receives one generic receipt when a paired device accepts or declines an outstanding request, including a locally approved visual reply. The insert and request transition share the same transaction and workspace lock; the unique source key and pending-state guard prevent duplicates. No request payload, credential, device label, image, URL or note text is included. Acceptance is a local decision, not proof that an application opened or a file was saved.

The existing inbox preferences, quiet hours, digest and opted-in Web Push delivery pipeline govern delivery. No new provider calls, payment, schema changes, automatic remote action or native background permission is introduced. The regression checks tenant isolation, duplicate decisions, visual privacy and generic receipt content. Native FCM/APNs, production notification commissioning and physical-device receipt verification remain gated.
