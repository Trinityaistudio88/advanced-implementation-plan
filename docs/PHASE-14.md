# Phase 14 — companion continuity and safety

This increment extends the existing companion, rather than introducing a second credential system.

- 14A.5: locally approved notes can be saved as text in a browser or as a new text file at an explicitly entered desktop destination. Desktop writes never overwrite existing files. The existing locally confirmed HTTPS opener and clipboard write remain available. No remote file reads, directory enumeration, arbitrary commands or background execution.
- 14B.3: the existing authenticated conversation history remains the cross-device source of truth; no second conversation database is introduced.
- 14B.5: emergency stop atomically revokes all existing companion credentials and outstanding pairing codes in the current workspace, cancels pending requests, and scrubs retained visual receipts. Device disconnect revokes only its own credential and pending requests even during pause. Existing roster and request history expose revocation and decision timestamps. This does not revoke account sessions, undo completed local actions, or prevent later explicit re-pairing.
- 14B.1/14B.2/14B.4: native Android/iOS installers, native push/background behavior, physical-device evidence and live production commissioning remain pending. Existing browser companion and push support must not be represented as native qualification.

No new schema migration, external provider call, billable inference, hosted deployment, or privileged OS automation is required by this increment.
