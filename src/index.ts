import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { Catalog } from "./core/store.ts";
import { buildServer } from "./mcp/server.ts";

async function main() {
  // Storage seam: a local dir for the exercise; swap for a shared backend in production.
  const catalog = new Catalog(process.env.CATALOG_DIR ?? "./catalog-data");
  const server = buildServer(catalog);
  // Transport seam: stdio for local use; swap for an HTTP transport to go cross-machine.
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error("skills-catalog MCP server failed to start:", err);
  process.exit(1);
});
