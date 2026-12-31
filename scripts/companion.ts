// Run locally with bun scripts/companion.ts. No secret on the command line or disk.
import { createInterface } from "node:readline/promises";
import { spawn } from "node:child_process";
import process from "node:process";
import { writeFile } from "node:fs/promises";
import { isAbsolute, extname } from "node:path";

const VERSION = "0.5.0";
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
function safeLink(value: string) {
  try {
    const url = new URL(value);
    const safe =
      url.protocol === "https:" &&
      value.startsWith("https://") &&
      !url.username &&
      !url.password &&
      /^[\x21-\x7e]+$/.test(value) &&
      !value.includes("\\") &&
      value.length <= 2000;
    return safe ? url : null;
  } catch {
    return null;
  }
}
function reviewedItem(value: unknown): value is Item {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<Item>;
  return (
    typeof item.id === "string" &&
    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(item.id) &&
    typeof item.payload === "string" &&
    item.payload.length > 0 &&
    item.payload.length <= 2000 &&
    clean(item.payload) === item.payload &&
    (item.kind === "note" || (item.kind === "link" && !!safeLink(item.payload)))
  );
}
function sameReviewedItem(approved: Item, returned: unknown): returned is Item {
  return (
    reviewedItem(returned) &&
    returned.id === approved.id &&
    returned.kind === approved.kind &&
    returned.payload === approved.payload
  );
}
async function boundedJson(response: Response): Promise<unknown> {
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Missing response.");
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0;
  let text = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 65536) throw new Error("Response too large.");
      text += decoder.decode(value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}
function launch(value: string): Promise<boolean> {
  const url = safeLink(value);
  if (!url) return Promise.resolve(false);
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
/** Write-only local clipboard action, never reads clipboard or runs a supplied command. */
async function copyNote(value: string): Promise<boolean> {
  if (value.length > 2000) return false;
  const options: [string, string[]][] =
    process.platform === "darwin"
      ? [["pbcopy", []]]
      : process.platform === "win32"
        ? [["clip.exe", []]]
        : process.platform === "linux"
          ? [
              ["wl-copy", []],
              ["xclip", ["-selection", "clipboard"]],
            ]
          : [];
  for (const [name, args] of options) {
    const result = await new Promise<boolean>((resolve) => {
      const child = spawn(name, args, {
        shell: false,
        stdio: ["pipe", "ignore", "ignore"],
        windowsHide: true,
      });
      child.once("error", () => resolve(false));
      child.once("close", (code) => resolve(code === 0));
      child.stdin?.on("error", () => resolve(false));
      child.stdin?.end(value);
      const timeout = setTimeout(() => {
        child.kill();
        resolve(false);
      }, 5000);
      child.once("close", () => clearTimeout(timeout));
      child.once("error", () => clearTimeout(timeout));
    });
    if (result) return true;
  }
  return false;
}
async function main(ui: ReturnType<typeof createInterface>) {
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
    return boundedJson(response);
  };
  let code = (await ui.question("Paste the one-time pairing code: ")).trim();
  if (
    (await ui.question("Pair this computer and receive owner requests? [y/N] "))
      .trim()
      .toLowerCase() !== "y"
  )
    return;
  const paired = (await call("pair", { credential: code, platform: "desktop", consent: true })) as {
    credential?: unknown;
    expiresAt?: unknown;
  };
  code = "";
  if (
    typeof paired.credential !== "string" ||
    !/^[a-f0-9-]{36}[.][a-f0-9-]{36}[.][a-f0-9-]{36}[.][a-f0-9]{64}$/i.test(paired.credential)
  )
    throw new Error("Invalid pairing response.");
  const credential = paired.credential;
  console.log(
    "Paired until " + clean(String(paired.expiresAt)) + ". Credential is held in memory only.",
  );
  for (;;) {
    const input = (await ui.question("Enter to check for requests, q to disconnect: "))
      .trim()
      .toLowerCase();
    if (input === "q") {
      await call("disconnect", { credential });
      console.log("Device credential revoked.");
      return;
    }
    if (input) continue;
    const { requests } = (await call("poll", { credential })) as { requests: Item[] };
    if (!Array.isArray(requests) || requests.length > 10 || !requests.every(reviewedItem))
      throw new Error("Invalid pending requests.");
    if (!requests.length) console.log("No pending requests.");
    for (const item of requests) {
      console.log(item.kind + ": " + item.payload);
      if (item.kind === "link") console.log("Browser target: " + safeLink(item.payload)?.href);
      const decision = (await ui.question("Accept locally? [y/N, s to skip] "))
        .trim()
        .toLowerCase();
      if (decision === "s") continue;
      const result = (await call("decide", {
        credential,
        id: item.id,
        accept: decision === "y",
      })) as { request?: Item };
      if (decision !== "y") continue;
      if (!sameReviewedItem(item, result.request)) throw new Error("Approval response mismatch.");
      if (result.request.kind === "note") {
        const copy = (
          await ui.question("Copy the accepted note to this computer’s clipboard? [y/N] ")
        )
          .trim()
          .toLowerCase();
        if (copy === "y")
          console.log(
            (await copyNote(result.request.payload))
              ? "Clipboard write completed."
              : "Clipboard write unavailable.",
          );
        const save = (await ui.question("Save accepted note to a new local text file? [y/N] "))
          .trim()
          .toLowerCase();
        if (save === "y") {
          // Destination is entered locally, never supplied remotely. Never overwrite.
          const destination = (await ui.question("Enter an absolute path ending in .txt: ")).trim();
          if (!isAbsolute(destination) || extname(destination).toLowerCase() !== ".txt") {
            console.log("Invalid text file destination.");
          } else {
            try {
              await writeFile(destination, result.request.payload, { flag: "wx", mode: 0o600 });
              console.log("New text file saved.");
            } catch {
              console.log("Could not save a new file. Existing files are never overwritten.");
            }
          }
        }
      }
      if (result.request.kind === "link") {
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
if (process.argv.includes("--version")) console.log("JARVIS Companion " + VERSION);
else if (process.argv.includes("--self-test")) {
  // No network, no OS action, no credentials. Runtime packaging smoke test only.
  if (
    !safeLink("https://example.test/path") ||
    safeLink("http://example.test") ||
    safeLink("https://u:p@example.test") ||
    safeLink("javascript:alert(1)") ||
    clean("x" + String.fromCharCode(27) + "y") !== "xy" ||
    safeLink("https://example.test/ path") ||
    safeLink("https://example.test/\\\\evil") ||
    !sameReviewedItem(
      { id: "00000000-0000-0000-0000-000000000001", kind: "note", payload: "approved" },
      { id: "00000000-0000-0000-0000-000000000001", kind: "note", payload: "approved" },
    ) ||
    sameReviewedItem(
      { id: "00000000-0000-0000-0000-000000000001", kind: "note", payload: "approved" },
      { id: "00000000-0000-0000-0000-000000000001", kind: "note", payload: "changed" },
    ) ||
    reviewedItem({ id: "invalid", kind: "note", payload: "approved" })
  )
    process.exitCode = 1;
  else console.log("JARVIS companion offline self-test passed");
} else {
  const ui = createInterface({ input: process.stdin, output: process.stdout });
  try {
    await main(ui);
  } catch {
    console.error(
      "Companion stopped. Check the trusted server, pairing expiry or revocation. No automatic retry.",
    );
    process.exitCode = 1;
  } finally {
    ui.close();
  }
}
