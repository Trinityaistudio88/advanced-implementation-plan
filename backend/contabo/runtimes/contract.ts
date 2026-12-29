import type { ActionInput, ToolId } from "../../../src/domain/actions/registry";

export interface Evidence {
  kind: "text" | "screenshot" | "result";
  content: string;
}
export interface RuntimeContext {
  /** Aborted by the emergency stop, a cancellation or the tool timeout. */
  signal: AbortSignal;
  /** Stable identity for remote request idempotency and workspace admission. */
  actionId?: string;
  workspaceId?: string;
  /** Present only for connected calls; decrypted just in time and never persisted or logged. */
  connection?: {
    url: string;
    kind: string;
    secret?: string;
    operation?: unknown;
    expectedToolHash?: string;
  };
}
/** `effectsPossible` separates "definitely did nothing" from "we cannot know". */
export class ActionError extends Error {
  constructor(
    readonly code: string,
    readonly effectsPossible: boolean,
    readonly evidence: Evidence[] = [],
  ) {
    super(code);
  }
}
/** Every executor implements this, so the engine never depends on a specific framework. */
export interface RuntimeAdapter {
  readonly tools: readonly ToolId[];
  health(): Promise<boolean>;
  execute(tool: ToolId, input: ActionInput, context: RuntimeContext): Promise<Evidence[]>;
  close(): Promise<void>;
}
