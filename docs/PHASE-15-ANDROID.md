# Phase 15A — native Android qualification

The Android native source, scoped backend platform labels, and disposable integration tests are identical to the already-successful Android/backend checks in PR #66. This independent change separates Android qualification from the iOS simulator runner queue.

The native app receives locally approved notes and HTTPS links using one-time pairing; it does not receive account authority or add any background execution. It supports native note sharing, locally confirmed link opening, credential revocation, and foreground refresh. Credentials are process-memory only, and the server platform label is self-declared, not device attestation. No production schema upgrade, physical-device connection, signed release or billing change is performed.

The iOS implementation remains in PR #66 and must complete its own simulator build and review before merging. Before customer distribution, Android still requires release signing, real-device testing on supported versions, production backend commissioning, privacy/permission review and distribution approval. Public debug APKs are qualification artifacts, not production release packages.
