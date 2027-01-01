import { expect, test } from "bun:test";
import { loginLinks } from "./login-links";
import { db, fixture, setupStudioEnvironment } from "./studio-testkit";

setupStudioEnvironment();

const address = () => crypto.randomUUID() + "@stranger.invalid";

test("strangers share a ceiling; customers and purchase invitations are not held back", async () => {
  const [before] = await db`SELECT count(*)::int AS n FROM login_tokens t
    WHERE t.expires_at>now()-interval '45 minutes'
    AND NOT EXISTS (SELECT 1 FROM customers c WHERE c.email=t.email)`;
  const mailed: string[] = [];
  const links = loginLinks({
    db,
    url: "https://mail.invalid/send",
    secret: "s",
    strangersPerHour: before.n + 2,
    send: (async (_url: unknown, init?: RequestInit) => {
      mailed.push(JSON.parse(String(init?.body)).email);
      return new Response("");
    }) as typeof fetch,
  });
  const [first, second, third, bought] = [address(), address(), address(), address()];
  for (const email of [first, second, third]) expect(await links.invite(email, true)).toBe("sent");
  expect(mailed).toEqual([first, second]);

  const who = await fixture();
  const [customer] = await db`SELECT email FROM customers WHERE id=${who.customer_id}`;
  for (let i = 0; i < 4; i++) await links.invite(customer.email, true);
  expect(await links.invite(customer.email)).toBe("suppressed");
  expect(await links.invite(bought)).toBe("sent");
  expect(mailed.filter((e) => e === customer.email)).toHaveLength(3);
  expect(mailed).toContain(bought);
});

test("nothing is stored or sent until delivery is configured", async () => {
  const links = loginLinks({ db, url: "http://mail.invalid", secret: "s", strangersPerHour: 5 });
  const email = address();
  expect(await links.invite(email, true)).toBe("not_configured");
  expect(await db`SELECT 1 FROM login_tokens WHERE email=${email}`).toHaveLength(0);
});
