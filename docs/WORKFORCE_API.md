# Workforce API (v1)

Session cookie required. Non-GET requests must come from `PUBLIC_APP_URL`. Responses are `{ "code": string, ... }`.

| Method and path                                                                     | Purpose                                                            |
| ----------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `GET /v1/workforce`                                                                 | Specialists, skills, custom agents, teams, missions, limits, quota |
| `GET /v1/workforce/missions/:id`                                                    | Tasks, findings and usage                                          |
| `GET /v1/workforce/missions/:id/events?after=`                                      | Event stream by polling                                            |
| `GET /v1/workforce/artifacts/:id`                                                   | Download a deliverable                                             |
| `POST /v1/workforce/missions`                                                       | Create (idempotent by `requestId`)                                 |
| `POST /v1/workforce/missions/:id/{approve,pause,resume,cancel,clarify,rate,delete}` | Lifecycle                                                          |
| `POST /v1/workforce/agents`, `/agents/:id`, `/agents/:id/archive`                   | Custom specialists (versioned)                                     |
| `POST /v1/workforce/teams`, `/teams/:id`, `/teams/:id/archive`                      | Saved teams                                                        |

Request fields and error codes are defined and validated in `backend/contabo/workforce.ts`. Breaking changes go under a new version prefix.
