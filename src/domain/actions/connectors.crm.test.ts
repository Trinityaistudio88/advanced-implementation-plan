import { describe, expect, it } from "vitest";
import { buildRequest } from "./connectors";

describe("CRM connectors", () => {
  it("builds only the catalogued requests", () => {
    expect(
      buildRequest("gohighlevel", "find_contact", { locationId: "loc1", email: "a@b.co" })!.url,
    ).toBe("https://services.leadconnectorhq.com/contacts/lookup?locationId=loc1&email=a%40b.co");
    expect(buildRequest("gohighlevel", "create_contact", { email: "a@b.co" })).toBeNull();
    expect(buildRequest("hubspot", "create_contact", { email: "a@b.co" })!.body).toEqual({
      properties: { email: "a@b.co" },
    });
    expect(buildRequest("hubspot", "delete_contact", {})).toBeNull();
  });
});
