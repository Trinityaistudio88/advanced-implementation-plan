/** Text shown on a paired device for approval must read exactly as it will be used: one line
 * ending, no control characters and no bidirectional overrides that reorder what is displayed.
 * The server applies this before queueing and the desktop companion verifies it. */
export function companionText(value: string) {
  return Array.from(value.replace(/\r\n?/g, "\n"))
    .filter((c) => {
      const n = c.charCodeAt(0);
      return (
        (n === 9 || n === 10 || n >= 32) &&
        !(n >= 127 && n <= 159) &&
        !(n >= 0x202a && n <= 0x202e) &&
        !(n >= 0x2066 && n <= 0x2069)
      );
    })
    .join("");
}
