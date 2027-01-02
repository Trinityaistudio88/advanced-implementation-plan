# Phase 28 — native graphical JARVIS desktop qualification

The Electron shell reuses the published Trinity ONE workspace. It does not replace the backend,
web UI, or the separate locally approved CLI companion. Shell functions are native: a graphical
window, fixed workspace navigation, a compact always-on-top mode, tray where supported, and an
optional global Ctrl/Command+Shift+J shortcut. Closing the window quits; hiding keeps the session
in memory. No automatic background execution.

## Isolation and current limitations

- The workspace origin is fixed to the existing documented published app; no arbitrary URL input,
  redirect to unrelated origins, renderer IPC, Node bridge, or webview.
- A nonpersistent partition discards its sign-in state on process exit. The shell does not retain
  account credentials on disk intentionally. Existing server authentication and licensing apply.
- All renderer permission requests, device grants, screen capture and downloads are denied in this
  qualification build. OAuth popups and external navigation are blocked. For voice, provider
  connections, document exports and browser integrations, open the fixed workspace in the ordinary
  browser through the native menu. There is no remote computer control.
- Runtime is pinned to Electron 45.8.3; packaging checks the archive against the official release
  per-asset SHA-256 digest pinned from the official GitHub release (https://github.com/electron/electron/releases/tag/v45.8.3). Review supported runtime updates before each customer release.
- CI runs pure policy tests, a real offline Linux renderer smoke test, and assembles Windows x64,
  macOS x64/arm64 and Linux x64 packages. These are unsigned test artifacts, not public installers.
  Cross-packaging does not mean native execution or physical-device certification has passed.
- No production deployment, customer signing credentials, certificate bypass or live billing.

## Release gates

Test on a physical Windows and macOS device, including display/layout, shortcut collision, tray,
sleep/restore, session isolation, sign-in, emergency stop, and secure browser handoff. Qualify
native voice only with explicit platform permissions and reliable stop-on-hide; implement signed,
notarized installers and verified updates before public distribution. Confirm the published web
origin and its deployment against the owner's server; do not change it to an unverified origin.

Run local policy tests with `node --test native/desktop/policy.test.cjs`. The GitHub Actions
workflow is the authoritative candidate packaging gate.
