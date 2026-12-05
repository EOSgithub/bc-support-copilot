// Integration: start the real MCP servers over stdio, as an agent would, and call their tools.
// Skipped when Postgres is not reachable (an error with REQUIRE_DB=1); docs-mcp needs the built index, search also Ollama.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { DATABASE_URL_DB } from "../src/mcp/db-tools.js";
import { DATABASE_URL_DOCS } from "../src/mcp/docs-mcp.js";
import { dbReachable, indexBuilt } from "./services.js";

const dbUp = await dbReachable(DATABASE_URL_DB);
const indexUp = dbUp && await indexBuilt(DATABASE_URL_DOCS);
const ollamaUp = await fetch(`${process.env.OLLAMA_URL ?? "http://127.0.0.1:11434"}/api/version`).then(() => true, () => false);

async function connect(script: string) {
  const client = new Client({ name: "test", version: "0" });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: ["--import", "tsx", script], env: { ...process.env } as Record<string, string> }));
  return client;
}
const call = async (c: Client, name: string, args: Record<string, unknown> = {}) => {
  const res = await c.callTool({ name, arguments: args });
  return JSON.parse((res.content as { text: string }[])[0]!.text);
};

describe.skipIf(!dbUp)("db-mcp", () => {
  let c: Client;
  beforeAll(async () => { c = await connect("src/mcp/db-server.ts"); }, 30_000);
  afterAll(() => c?.close());

  it("exposes three read-only tools", async () => {
    const { tools } = await c.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(["describe_table", "list_tables", "query_db"]);
    expect(tools.every((t) => t.annotations?.readOnlyHint)).toBe(true);
  });

  it("lists and describes tables, with allowed option values", async () => {
    const tables = await call(c, "list_tables");
    expect(tables.find((t: { name: string }) => t.name === "customer").rows).toBe(5);
    const desc = await call(c, "describe_table", { table: "customer" });
    expect(desc.columns.find((col: { name: string }) => col.name === "blocked").description).toMatch(/Ship \| Invoice \| All/);
    expect(desc).not.toHaveProperty("sample_rows");
  });

  it("answers a ticket-style query", async () => {
    const r = await call(c, "query_db", { sql: "SELECT no, blocked FROM customer WHERE no = '30000';" });
    expect(r.rows).toEqual([{ no: "30000", blocked: "Ship" }]);
  });

  it("returns dates as written, without a time zone shift", async () => {
    const r = await call(c, "query_db", { sql: "SELECT last_date_modified FROM item WHERE no = '1896-S'" });
    expect(r.rows).toEqual([{ last_date_modified: "2026-03-10" }]);
  });

  it("enforces the row limit", async () => {
    const r = await call(c, "query_db", { sql: "SELECT * FROM generate_series(1, 1000) g", max_rows: 10 });
    expect(r).toMatchObject({ row_count: 10, truncated: true });
  });

  it("refuses the COMMIT injection and writes, and the data is intact", async () => {
    expect((await call(c, "query_db", { sql: "COMMIT; DROP SCHEMA bc CASCADE;" })).error).toMatch(/one statement/);
    expect((await call(c, "query_db", { sql: "WITH d AS (DELETE FROM item RETURNING *) SELECT * FROM d" })).error).toMatch(/DELETE/);
    expect((await call(c, "query_db", { sql: "SELECT count(*)::int AS n FROM item" })).rows[0].n).toBe(7);
  });

  it("refuses the two bypasses found in review (CTE shadowing a catalog, functions reading tables by name)", async () => {
    expect((await call(c, "query_db", { sql: "WITH pg_roles AS (SELECT * FROM pg_roles) SELECT rolname FROM pg_roles" })).error).toMatch(/pg_roles/);
    expect((await call(c, "query_db", { sql: "SELECT * FROM ts_stat('SELECT tsv FROM public.chunks')" })).error).toMatch(/ts_stat/);
    expect((await call(c, "query_db", { sql: "SELECT table_to_xml('public.index_meta', false, false, '')" })).error).toMatch(/table_to_xml/);
  });

  it("stops long queries with the statement timeout", async () => {
    const r = await call(c, "query_db", { sql: "SELECT count(*) FROM generate_series(1, 1000000000) g" });
    expect(r.error).toMatch(/statement timeout/);
  }, 15_000);
});

describe.skipIf(!indexUp)("docs-mcp", () => {
  let c: Client;
  beforeAll(async () => { c = await connect("src/mcp/docs-server.ts"); }, 30_000);
  afterAll(() => c?.close());

  it("returns a KB entry with its metadata", async () => {
    const doc = await call(c, "get_doc", { doc_id: "KB-0007" });
    expect(doc).toMatchObject({ source: "kb", status: "obsolete", superseded_by: "KB-0031" });
  });

  it("returns a whole documentation page", async () => {
    const doc = await call(c, "get_doc", { doc_id: "sales-how-drop-shipment" });
    expect(doc.url).toMatch(/learn\.microsoft\.com/);
    expect(doc.content).toMatch(/Drop Shipment/);
  });

  it.skipIf(!ollamaUp)("searches across sources and replaces superseded KB entries", async () => {
    const hits = await call(c, "search_docs", { query: "ask IT to clear Allow Posting From in General Ledger Setup", sources: ["kb"] });
    expect(hits[0]).toMatchObject({ doc_id: "KB-0031", replaces: ["KB-0007"] });
  }, 30_000);
});
