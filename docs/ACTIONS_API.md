# Actions API (`/v1/actions`)

Session cookie required; POST also requires the app origin. Errors are `{ "code": "..." }`.

| Method and path                              | Body                                     | Result                                        |
| -------------------------------------------- | ---------------------------------------- | --------------------------------------------- |
| GET `/v1/actions`                            |                                          | control, limits, last 30 actions, connections |
| POST `/v1/actions`                           | `requestId`, `tool`, `input`             | `id`, `digest`, `risk`, `decision`            |
| GET `/v1/actions/:id`                        |                                          | action, events, evidence                      |
| GET `/v1/actions/evidence/:id`               |                                          | JPEG screenshot                               |
| POST `/:id/approve`                          | `digest`, `confirm:"CONFIRM"` for risk 4 |                                               |
| POST `/:id/cancel`                           |                                          |                                               |
| POST `/:id/reconcile`                        | `happened: boolean`                      |                                               |
| POST `/stop`                                 | `stopped: boolean`                       |                                               |
| POST `/autonomy`                             | `ask_always` or `read_automatically`     |                                               |
| POST `/connections`                          | `name`, HTTPS `url`, optional `token`    |                                               |
| POST `/connections/:id/tools`                | `tool`, `enabled`, `mode`                |                                               |
| POST `/connections/:id/{refresh,disconnect}` |                                          |                                               |

Tools: `browser.read {url}`; `browser.act {url, expectText, steps[]}` with `goto|click|fill|select|
press|waitFor`; `mcp.call {connectionId, tool, arguments}`.

## Workforce additions

`POST /v1/workforce/missions/:id/replan {instruction?, agentIds?}` (before any work starts),
`GET /v1/workforce/performance`, `GET /v1/workforce/agents/:id/versions`, `actionIds` (up to 3) on
mission creation, `messages` and `verification.scores` on mission detail.
