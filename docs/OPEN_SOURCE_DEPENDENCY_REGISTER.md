# Open source dependency register

Inspected 2026-12-28 from shallow clones. Only the root licence file and head commit were read;
subdirectory and transitive licences of projects that were **not adopted** were not reviewed, so
none of those is certified. Machine-readable: `dependencies.manifest.json`. Installed packages:
`sbom-action-runtimes.cdx.json` and `backend/contabo/runtimes/THIRD_PARTY_NOTICES.md`.

| Project            | Commit         | Latest tag seen | Licence                      | Decision                                                       | Why                                                                                       |
| ------------------ | -------------- | --------------- | ---------------------------- | -------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| OpenJarvis         | `5e15339ef6ff` | v1.0.4          | Apache-2.0                   | Not integrated                                                 | Needs a paired desktop companion, which does not exist yet.                               |
| Hermes Agent       | `6e132396b83d` | v2026.9.24      | MIT                          | Not integrated                                                 | Needs an isolated Python worker and a tool proxy so it cannot bypass the Action Engine.   |
| Browser Use        | `fb2d8d0d31b2` | 1.0.12          | MIT                          | Not integrated                                                 | A model chooses its steps; every step would need interception and approval binding first. |
| Playwright         | `854ed017757d` | v1.66.1         | Apache-2.0                   | Adopted: playwright-core 1.63.0                                | Deterministic steps, request interception, isolated contexts.                             |
| Stagehand          | `5ef2e6f9e0c6` | v2.2.0          | MIT                          | Not adopted                                                    | Its value is model-driven selectors; no measured need over Playwright yet.                |
| MCP TypeScript SDK | `09a097deb995` | v2.6.0          | MIT to Apache-2.0 transition | Adopted: @modelcontextprotocol/sdk 1.32.3 (package field: MIT) | Official protocol implementation; no custom protocol code.                                |
| OpenHands          | `9e2b45125477` | v1.60.0         | MIT (root licence)           | Not integrated                                                 | Needs a per-tenant code sandbox (microVM or equivalent) that is not provisioned.          |
| Temporal           | `3d5633b06052` | v1.33.0         | MIT                          | Not adopted                                                    | See ADR-DURABLE-EXECUTION.                                                                |

| Project    | Evaluated            | Adapter | Runtime deployed | Integration tested | Security tested                       | Production verified |
| ---------- | -------------------- | ------- | ---------------- | ------------------ | ------------------------------------- | ------------------- |
| Playwright | yes                  | yes     | no               | yes                | partly (egress, credentials, tenancy) | no                  |
| MCP SDK    | yes                  | yes     | no               | yes (local server) | partly                                | no                  |
| Other six  | licence and fit only | no      | no               | no                 | no                                    | no (disabled)       |
