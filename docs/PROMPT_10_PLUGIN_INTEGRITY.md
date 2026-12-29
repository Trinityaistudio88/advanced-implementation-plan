# Prompt 10 – plugin integrity and safe integration dispatch

This increment extends the existing plugin and MCP systems; it preserves PR #34’s operator-declared local MCP, OAuth and explicitly permissioned sandboxed code steps. It is not a general-purpose executable plugin host.

- Optional package dependencies pin the exact package key, published version and SHA-256 manifest digest. Dependencies are workspace-local, checked on inspection, installation, reactivation and rollback. Missing, disabled, mismatched, cyclic or excessively deep dependency graphs fail closed.
- Active dependents prevent incompatible upgrades or rollbacks. Switching off a package also switches off transitive dependents, archives their skills and cancels outstanding pinned workflows using the existing lifecycle. Re-enabling a dependency does not reactivate its dependents automatically.
- MCP tool definitions are checked in the same remote session immediately before execution. Up to four catalog pages and 200 tools are supported; ambiguous or oversized catalogs are refused. There is no cross-origin credential forwarding. A changed catalog stops dispatch and clears cached tool permissions until rediscovery and explicit review. Stale discovery results cannot overwrite a refreshed or reconnected connection.
- The MCP check compares the reviewed name, description, input schema and destructive hint. It does not prove the remote server's behavior or eliminate remote changes between discovery and dispatch. Existing policy, approvals, entitlements, egress controls and spending restrictions remain in force.
- Next: signed provenance policy and further isolation certification; live provider commissioning; visual computer control and interactive artifacts. No production credentials, paid calls or deployment are needed for this increment.

Regression coverage: package dependency isolation, digest mismatch, transitive revocation, incompatible upgrade, cycles, and approved remote MCP definition drift and stale discovery after reconnect.
