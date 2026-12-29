/** Hermes Agent's documented runs API, described so the API importer can offer it: start a task,
 * check it, stop it. No separate runtime is needed and nothing waits while Hermes works.
 * https://hermes-agent.nousresearch.com/docs/user-guide/features/api-server */
export function hermesDescription(url: string) {
  const runId = [{ name: "run_id", in: "path", required: true }];
  return JSON.stringify({
    openapi: "3.0.0",
    servers: [{ url }],
    paths: {
      "/v1/runs": {
        post: {
          operationId: "start_task",
          summary: 'Give Hermes a task. Body: {"input": "what to do"}. It can run commands.',
          requestBody: {},
          "x-destructive": true,
        },
      },
      "/v1/runs/{run_id}": {
        get: { operationId: "check_task", summary: "Status and result", parameters: runId },
      },
      "/v1/runs/{run_id}/stop": {
        post: { operationId: "stop_task", summary: "Stop a running task", parameters: runId },
      },
    },
  });
}
