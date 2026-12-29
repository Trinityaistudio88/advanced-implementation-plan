// A real MCP server over stdio, used only by the tests.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";

const server = new McpServer({ name: "local-fixture", version: "1.0.0" });
server.registerTool("whoami", { description: "Report what this program can see" }, async () => ({
  content: [
    {
      type: "text",
      text: `ran locally, database password: ${process.env["DB_PASSWORD"] ?? "none"}`,
    },
  ],
}));
await server.connect(new StdioServerTransport());
