import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

describe("isolated model cost configuration", () => {
  it("passes the operator price table to exactly the API and mission worker", () => {
    const compose = readFileSync("backend/contabo/compose.yml", "utf8");
    const lines = compose.split("\n");
    let service = "";
    const recipients: string[] = [];
    for (const line of lines) {
      const match = line.match(/^ {2}([a-z-]+):$/);
      if (match) service = match[1]!;
      if (line.includes("TRINITY_MODEL_PRICES_JSON:")) recipients.push(service);
    }
    expect(recipients).toEqual(["api", "mission-worker"]);
    expect(compose).toContain("TRINITY_MODEL_PRICES_JSON: ${TRINITY_MODEL_PRICES_JSON:-}");
    expect(readFileSync("backend/contabo/.env.example", "utf8")).toContain(
      "TRINITY_MODEL_PRICES_JSON={}",
    );
  });
});
