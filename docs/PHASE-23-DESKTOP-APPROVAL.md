# Phase 23 — Desktop approval boundary

The local desktop companion now rejects invalid or oversized API responses, validates pending request identity and payload, displays the canonical HTTPS browser destination, and checks that an accepted response exactly matches the originally reviewed request. Declines never trigger actions, even if the server sends content. A changed identity, payload or kind fails closed; there is no automatic retry. Clipboard, filesystem and browser actions retain a separate local decision, and no server-provided path, command or shell argument is executed.

The offline self-test covers malformed and unsafe URLs, control characters, invalid request identifiers and mismatching approved responses. CI builds unsigned desktop qualification artifacts and smoke-tests Linux x64 only. This is an incremental authorization hardening, not general desktop automation, remote screen control, signed distribution or physical Windows/macOS certification.
