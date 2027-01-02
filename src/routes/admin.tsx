import { createFileRoute } from "@tanstack/react-router";
import { KeyDesk } from "@/integrations/KeyDesk";

export const Route = createFileRoute("/admin")({
  head: () => ({
    meta: [{ title: "Key desk — TRINITY ONE" }, { name: "robots", content: "noindex, nofollow" }],
  }),
  component: KeyDesk,
});
