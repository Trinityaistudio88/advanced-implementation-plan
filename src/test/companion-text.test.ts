import { describe, expect, it } from "vitest";
import { companionText } from "@/domain/companion-text";
import { companionPayload } from "../../backend/contabo/companion";

describe("companion text", () => {
  it("queues only what a paired device will accept", () => {
    const hostile = "one\r\ntwo\rthree\u0007\u202e\u2066\u0085\tfour";
    const queued = companionPayload("note", hostile)!;
    expect(queued).toBe("one\ntwo\nthree\tfour");
    // The desktop companion stops on any payload that cleaning would still change.
    expect(companionText(queued)).toBe(queued);
    expect(companionPayload("note", "\u0007\u202e ")).toBeNull();
  });
});
