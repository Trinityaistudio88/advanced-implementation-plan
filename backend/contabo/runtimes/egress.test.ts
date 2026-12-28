import { expect, test } from "bun:test";
import { createEgress } from "./egress";

test("plain HTTP through the guard is never reused, so back-to-back requests all succeed", async () => {
  const site = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response("ok") });
  const egress = await createEgress({
    resolve: async () => ["127.0.0.1"],
    blocked: () => false,
    dial: () => ({ host: "127.0.0.1", port: site.port! }),
  });
  try {
    for (let i = 0; i < 200; i++) {
      const response = await fetch("http://site.example.com/", {
        method: "POST",
        body: "x",
        proxy: egress.url,
      });
      expect(response.headers.get("connection")).toBe("close");
      expect(await response.text()).toBe("ok");
    }
  } finally {
    await egress.close();
    await site.stop(true);
  }
});
