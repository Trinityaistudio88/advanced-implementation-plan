/** The page-level shortcut is intentionally not a global OS keyboard hook. */
export function isCommandCenterShortcut(
  event: Pick<
    KeyboardEvent,
    | "key"
    | "metaKey"
    | "ctrlKey"
    | "shiftKey"
    | "altKey"
    | "repeat"
    | "isComposing"
    | "defaultPrevented"
  >,
): boolean {
  return (
    (event.metaKey || event.ctrlKey) &&
    !event.shiftKey &&
    !event.altKey &&
    !event.repeat &&
    !event.isComposing &&
    !event.defaultPrevented &&
    event.key.toLowerCase() === "k"
  );
}

/** The live app doesn't expose the demo plan-switch destination. */
export function isCommandDestinationVisible(to: string, live: boolean): boolean {
  return !(live && to === "/plans");
}
