import type { SQL } from "bun";
import {
  mcpRisk,
  TOOLS,
  usesConnection,
  type Risk,
  type ToolId,
} from "../../src/domain/actions/registry";
import type { Definition } from "../../src/domain/workflow/graph";
import { mcpTool } from "./action-engine";
import { AUTHORIZATION_LIMITS, grantStep, hasRoom, stepScope } from "./authorizations";
import type { OperationIdentity } from "./operations";

const json = (code: string, status = 200, extra: object = {}) =>
  Response.json(
    { code, ...extra },
    { status, headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" } },
  );
const fromJson = <T>(v: unknown): T => (typeof v === "string" ? JSON.parse(v) : v) as T;

/** Lets the published version of one automation run its own steps unattended, for a limited
 * number of uses and days. A step that changes something must have fixed values, so earlier data
 * cannot decide what is sent; high-risk steps always ask. */
export async function permitWorkflow(
  tx: SQL,
  who: OperationIdentity,
  workflowId: string,
  body: Record<string, unknown>,
) {
  const whole = (v: unknown, max: number) =>
    Number.isInteger(v) && (v as number) >= 1 && (v as number) <= max;
  const { uses, days } = body;
  if (!whole(uses, AUTHORIZATION_LIMITS.uses) || !whole(days, AUTHORIZATION_LIMITS.days))
    return json("invalid_authorization", 400);
  const [w] = await tx`SELECT w.name,w.active_version,v.definition FROM workflows w
    JOIN workflow_versions v ON v.workflow_id=w.id AND v.version=w.active_version
    WHERE w.id=${workflowId} AND w.enabled AND w.archived_at IS NULL`;
  if (!w) return json("publish_first", 409);
  const granted: { tool: string; summary: string; scope: string; node: string }[] = [];
  const skipped: { node: string; reason: string }[] = [];
  for (const node of fromJson<Definition>(w.definition).nodes) {
    if (node.type !== "action") continue;
    const tool = node.config["tool"] as ToolId;
    const input = node.config["input"] as { connectionId?: string; tool?: string };
    let risk: Risk = TOOLS[tool].risk;
    let definition = "";
    if (usesConnection(tool)) {
      const found = await mcpTool(tx, input.connectionId!, input.tool!);
      if (!found) {
        skipped.push({ node: node.id, reason: "tool_unavailable" });
        continue;
      }
      risk = mcpRisk(found.tool);
      definition = found.tool.hash;
    }
    const reason =
      risk > 3
        ? "always_needs_approval"
        : risk > 1 && JSON.stringify(input).includes("{{")
          ? "values_come_from_earlier_steps"
          : null;
    if (reason) skipped.push({ node: node.id, reason });
    else
      granted.push({
        node: node.id,
        tool,
        summary: `${w.name} · ${node.label}`.slice(0, 500),
        scope: stepScope(workflowId, w.active_version, node.id, definition),
      });
  }
  if (!(await hasRoom(tx, granted.length))) return json("authorization_limit", 409);
  for (const step of granted) await grantStep(tx, who, step, uses as number, days as number);
  return json("saved", 201, { granted: granted.map((g) => g.node), skipped });
}
