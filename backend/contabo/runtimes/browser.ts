import { chromium, type Browser, type Page } from "playwright-core";
import type { ActionInput, Step, ToolId } from "../../../src/domain/actions/registry";
import { ActionError, type Evidence, type RuntimeAdapter } from "./contract";

const MAX_TEXT = 20_000;

export interface BrowserOptions {
  proxy: string;
  executablePath?: string;
  /** Chromium's own process sandbox. Needs the seccomp profile when inside a container. */
  sandbox?: boolean;
}

/** Deterministic browser execution: no model chooses or alters any step. */
export function browserRuntime(options: BrowserOptions): RuntimeAdapter {
  let browser: Browser | null = null;
  const launch = async () => {
    if (browser?.isConnected()) return browser;
    browser = await chromium.launch({
      ...(options.executablePath ? { executablePath: options.executablePath } : {}),
      chromiumSandbox: options.sandbox ?? false,
      // "<-loopback>" stops Chromium from bypassing the guard for local addresses.
      proxy: { server: options.proxy, bypass: "<-loopback>" },
      args: ["--force-webrtc-ip-handling-policy=disable_non_proxied_udp"],
    });
    return browser;
  };

  async function capture(page: Page): Promise<Evidence[]> {
    const text = await page.locator("body").innerText({ timeout: 5000 });
    const image = await page.screenshot({ type: "jpeg", quality: 60, timeout: 10_000 });
    return [
      {
        kind: "text",
        content: `${await page.title()}\n${page.url()}\n\n${text}`.slice(0, MAX_TEXT),
      },
      { kind: "screenshot", content: image.toString("base64") },
    ];
  }

  async function run(page: Page, step: Step, interacting: () => void) {
    if (step.action === "goto") return void (await page.goto(step.url!));
    const target = page.locator(step.selector!);
    if (step.action === "waitFor") return target.waitFor();
    if (step.action === "click") return (interacting(), target.click());
    // Credentials are never typed by automation; the customer signs in on their own.
    if ((await target.getAttribute("type"))?.toLowerCase() === "password")
      throw new ActionError("credential_entry_refused", false);
    interacting();
    if (step.action === "fill") return target.fill(step.value!);
    if (step.action === "select") return void (await target.selectOption(step.value!));
    return target.press(step.value!);
  }

  return {
    tools: ["browser.read", "browser.act"],
    async health() {
      return !!(await launch().catch(() => null));
    },
    async execute(tool: ToolId, input: ActionInput, { signal }) {
      const {
        url,
        steps = [],
        expectText,
      } = input as {
        url: string;
        steps?: Step[];
        expectText?: string;
      };
      const hosts = new Set(
        [url, ...steps.flatMap((s) => (s.url ? [s.url] : []))].map((u) => new URL(u).hostname),
      );
      // A fresh context per action: no cookies or storage cross between customers or runs.
      const context = await (
        await launch()
      ).newContext({
        acceptDownloads: false,
        serviceWorkers: "block",
      });
      const abort = () => void context.close().catch(() => {});
      signal.addEventListener("abort", abort, { once: true });
      let changed = false;
      let page: Page | null = null;
      try {
        await context.route("**/*", (route) => {
          const request = route.request();
          const host = new URL(request.url()).hostname;
          // Pages may load assets elsewhere, but may not navigate or send data elsewhere.
          const sends =
            request.isNavigationRequest() || !["GET", "HEAD"].includes(request.method());
          return sends && !hosts.has(host) ? route.abort("blockedbyclient") : route.continue();
        });
        page = await context.newPage();
        context.on("page", (other) => {
          if (other !== page) void other.close().catch(() => {});
        });
        page.setDefaultTimeout(15_000);
        const response = await page.goto(url);
        if (!response || response.status() >= 400)
          throw new ActionError("page_unavailable", false, await capture(page));
        // From the first interaction on, the outcome of a failure cannot be assumed.
        for (const step of steps) await run(page, step, () => (changed = true));
        if (tool === "browser.act") {
          const found = await page
            .getByText(expectText!)
            .first()
            .waitFor()
            .then(
              () => true,
              () => false,
            );
          if (!found) throw new ActionError("expected_text_missing", true, await capture(page));
        }
        return await capture(page);
      } catch (error) {
        if (error instanceof ActionError) {
          if (error.code === "credential_entry_refused" && page)
            throw new ActionError(error.code, changed, await capture(page).catch(() => []));
          throw error;
        }
        const evidence = page ? await capture(page).catch(() => []) : [];
        throw new ActionError(signal.aborted ? "stopped" : "browser_failed", changed, evidence);
      } finally {
        signal.removeEventListener("abort", abort);
        await context.close().catch(() => {});
      }
    },
    async close() {
      await browser?.close();
      browser = null;
    },
  };
}
