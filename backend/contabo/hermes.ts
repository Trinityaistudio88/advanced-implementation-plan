import { hermesStartAllowed } from "../../src/domain/actions/hermes";

/** An isolated profile and one explicitly commissioned workspace; disabled by default. */
export function canStartHermes(workspace: string | undefined, origin: string): boolean {
  return hermesStartAllowed(
    workspace,
    origin,
    Bun.env["TRINITY_HERMES_WORKSPACE_ID"],
    Bun.env["TRINITY_HERMES_START_ENDPOINT"],
  );
}
