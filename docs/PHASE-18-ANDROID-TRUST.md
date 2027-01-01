# Phase 18 — Android local biometric trust

Android 11+ devices with enrolled strong biometrics can explicitly save a companion pairing. The AES-256-GCM key is Android Keystore-managed, authenticated per cryptographic operation and invalidated on biometric enrolment changes. Only ciphertext and IV are in private preferences; backup remains disabled. No account token, request content or secret is added to browser storage. Android 8–10 and devices without strong biometrics retain memory-only pairing. 

Unlock requires biometric authentication and a successful server poll before actions are available. The existing 24-hour maximum pairing lifetime, owner session lifetime, workspace scope, pause and revocation rules remain unchanged. Backgrounding the app locks a saved active pairing, removing rendered requests and the in-memory credential. An explicit local forget removes the ciphertext/key but does not assert server revocation; disconnect while unlocked or owner-side revocation is required for that. No native background network actions were added.

## Qualification
- CI: compile debug APK and run Android lint.
- Physical-device acceptance still required: opt in, cancel consent, unlock after restart, lock on background, cancel authentication, verify strong-biometric-only fallback, change biometric enrollment, revoke remotely and ensure next unlock fails, expire pairing, disconnect and verify owner audit, tamper with encrypted preferences, check backup exclusion and no credential logs.
- iOS Keychain and LocalAuthentication, release signing and production commissioning are separate outstanding gates. Debug artifacts are not commercial releases.
