# Phase 15B — native iOS companion qualification

Native SwiftUI iPhone/iPad foreground companion against the already merged narrow device protocol. Uses the trusted HTTPS origin and a one-time owner pairing code, process-memory credential, no cookies or redirects, bounded responses, local consent and exact receipt matching, native text sharing and explicit HTTPS link opening. It does not gain account session privileges or remote OS controls. A privacy cover is shown when the scene is inactive.

The Android source and protocol changes were independently verified and merged in PR #68. This branch includes only the remaining iOS source and simulator workflow on top of main; the original combined native CI run remains historical evidence. No new hosted migration or provider spend.

The workflow produces an ad-hoc signed simulator bundle only. Native release signing, physical iPhone/iPad testing, actual backend commissioning, native background delivery (APNs), native chat, persistent pairing and authorized distribution remain unverified. Do not represent the simulator bundle as a device-installable customer release.
