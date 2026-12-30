// Run locally with bun scripts/companion.ts. No secret on the command line or disk.
import { createInterface } from "node:readline/promises";
import { spawn } from "node:child_process";
import process from "node:process";

const ui = createInterface({ input: process.stdin, output: process.stdout });
const clean = (value: string) =>
  Array.from(value)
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
type Item = { id: string; kind: "note" | "link"; payload: string };
function launch(value: string): Promise<boolean> {
  const url = new URL(value);
  if (url.protocol !== "https:" || url.username || url.password) return Promise.resolve(false);
  const name =
    process.platform === "darwin"
      ? "open"
      : process.platform === "win32"
        ? "explorer.exe"
        : process.platform === "linux"
          ? "xdg-open"
          : null;
  if (!name) return Promise.resolve(false);
  return new Promise((resolve) => {
    const child = spawn(name, [url.href], { shell: false, stdio: "ignore", windowsHide: true });
    child.once("error", () => resolve(false));
    child.once("spawn", () => resolve(true));
  });
}
async function main() {
  const origin = new URL((await ui.question("JARVIS HTTPS server origin: ")).trim());
  if (
    origin.protocol !== "https:" ||
    origin.username ||
    origin.password ||
    origin.pathname !== "/" ||
    origin.search ||
    origin.hash
  )
    throw new Error("Use the exact trusted HTTPS origin.");
  const call = async (path: string, data: object) => {
    const response = await fetch(new URL("/v1/companion/client/" + path, origin), {
      method: "POST",
      redirect: "error",
      headers: { "content-type": "application/json", origin: origin.origin },
      body: JSON.stringify(data),
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw new Error("Server rejected request (" + response.status + ").");
    return response.json();
  };
  let code = (await ui.question("Paste the one-time pairing code: ")).trim();
  if (
    (await ui.question("Pair this computer and receive owner requests? [y/N] "))
      .trim()
      .toLowerCase() !== "y"
  )
    return;
  const paired = await call("pair", { credential: code, platform: "desktop", consent: true });
  code = "";
  const credential = String(paired.credential);
  console.log(
    "Paired until " + clean(String(paired.expiresAt)) + ". Credential is held in memory only.",
  );
  for (;;) {
    const input = (await ui.question("Enter to check for requests, q to disconnect: "))
      .trim()
      .toLowerCase();
    if (input === "q") return;
    if (input) continue;
    const { requests } = (await call("poll", { credential })) as { requests: Item[] };
    if (!requests.length) console.log("No pending requests.");
    for (const item of requests) {
      console.log(clean(item.kind) + ": " + clean(item.payload));
      const decision = (await ui.question("Accept locally? [y/N, s to skip] "))
        .trim()
        .toLowerCase();
      if (decision === "s") continue;
      const result = (await call("decide", {
        credential,
        id: item.id,
        accept: decision === "y",
      })) as { request?: Item };
      if (result.request?.kind === "link") {
        // A second, local, explicit decision opens the already accepted link.
        const open = (await ui.question("Open the accepted HTTPS link in your browser? [y/N] "))
          .trim()
          .toLowerCase();
        if (open === "y")
          console.log(
            (await launch(result.request.payload))
              ? "Browser launch requested."
              : "Browser launch unavailable.",
          );
      }
    }
  }
}
try {
  await main();
} catch {
  console.error(
    "Companion stopped. Check the trusted server, pairing expiry or revocation. No automatic retry.",
  );
  process.exitCode = 1;
} finally {
  ui.close();
}
