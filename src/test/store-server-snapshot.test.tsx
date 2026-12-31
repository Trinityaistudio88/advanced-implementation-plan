import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { createSeed } from "@/store/seed";
import { __setStateForTests, getState, useApp } from "@/store/store";

describe("server snapshot", () => {
  it("keeps matching the server markup after the client loads other data", () => {
    const Email = () => <p>{useApp((s) => s.customer.email)}</p>;
    const before = renderToString(<Email />);
    const seed = createSeed("2026-12-31T12:00:00.000Z");
    __setStateForTests({ ...seed, customer: { ...seed.customer, email: "saved@example.com" } });
    expect(getState().customer.email).toBe("saved@example.com");
    expect(renderToString(<Email />)).toBe(before);
  });
});
