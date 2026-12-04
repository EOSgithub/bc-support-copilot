// db-mcp: read-only access to the synthetic Business Central database (schema "bc"), over stdio.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { BcDatabase } from "./db-tools.js";

const db = new BcDatabase();
const server = new McpServer({ name: "db-mcp", version: "0.1.0" });
const json = (data: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(data, null, 1) }] });
const readOnly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

server.registerTool(
  "list_tables",
  {
    title: "List tables",
    description: "List the tables of the company's Business Central database (read-only copy), with a description and row count.",
    annotations: readOnly,
  },
  async () => json(await db.listTables()),
);

server.registerTool(
  "describe_table",
  {
    title: "Describe table",
    description: "Columns of one table (type, allowed values of option fields) and 3 sample rows. Call it before writing a query on that table.",
    inputSchema: { table: z.string().describe("Table name from list_tables, e.g. customer") },
    annotations: readOnly,
  },
  async ({ table }) => json(await db.describeTable(table)),
);

server.registerTool(
  "query_db",
  {
    title: "Query database",
    description:
      "Run one read-only SELECT on the Business Central tables (schema bc, no prefix needed). " +
      "Use it to check the actual setup or data behind a ticket. Writes, multiple statements and system tables are refused.",
    inputSchema: {
      sql: z.string().describe("One SELECT statement, e.g. SELECT no, blocked FROM customer WHERE no = '30000'"),
      max_rows: z.number().int().min(1).max(200).optional().describe("Maximum rows to return (default 50)"),
    },
    annotations: readOnly,
  },
  async ({ sql, max_rows }) => json(await db.queryDb(sql, max_rows)),
);

await server.connect(new StdioServerTransport());
const shutdown = async () => {
  await db.close();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
