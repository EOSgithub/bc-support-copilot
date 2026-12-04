// docs-mcp: search over the Business Central documentation, the company KB and helpdesk notes, over stdio.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { Knowledge } from "./docs-mcp.js";

const kb = new Knowledge();
const server = new McpServer({ name: "docs-mcp", version: "0.1.0" });
const json = (data: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(data, null, 1) }] });
const readOnly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

server.registerTool(
  "search_docs",
  {
    title: "Search knowledge",
    description:
      "Semantic search over three sources: 'docs' (official Microsoft Business Central documentation), " +
      "'kb' (the company's internal knowledge base: company rules, may be outdated) and 'helpdesk' (closed ticket notes). " +
      "Each hit has its source, status and updated_at. Entries replaced by a newer KB article come back as that article, with 'replaces'. " +
      "Works in English and Italian; search again with the terms you find if the first results miss.",
    inputSchema: {
      query: z.string().describe("What to look for, in your own words or keywords"),
      sources: z.array(z.enum(["docs", "kb", "helpdesk"])).optional().describe("Limit to some sources (default: all)"),
      k: z.number().int().min(1).max(15).optional().describe("Number of hits (default 7)"),
    },
    annotations: readOnly,
  },
  async ({ query, sources, k }) => json(await kb.searchDocs(query, sources, k)),
);

server.registerTool(
  "get_doc",
  {
    title: "Get document",
    description: "Full text of one documentation page or KB/helpdesk entry, by the doc_id returned by search_docs.",
    inputSchema: { doc_id: z.string().describe("e.g. sales-how-drop-shipment or KB-0014") },
    annotations: readOnly,
  },
  async ({ doc_id }) => json(await kb.getDoc(doc_id)),
);

await server.connect(new StdioServerTransport());
const shutdown = async () => {
  await kb.close();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
