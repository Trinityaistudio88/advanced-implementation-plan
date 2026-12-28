/** A real worker process for the restart drill: it claims one action, then never finishes. */
import { runActions } from "./action-engine";
import { db } from "./studio-testkit";

const who = { customer_id: process.argv[2]!, workspace_id: process.argv[3]! };
await runActions(db, who, "doomed", {
  vaultKey: "",
  runtimes: [
    {
      tools: ["browser.read", "browser.act"],
      health: async () => true,
      execute: () => {
        console.log("claimed");
        return new Promise<never>(() => {});
      },
      close: async () => {},
    },
  ],
});
