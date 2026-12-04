import { describe, it, expect } from "vitest";
import { checkSelect } from "../src/mcp/sql-guard.js";

const TABLES = new Set(["item", "customer", "sales_header", "sales_line"]);
const ok = async (sql: string) => {
  const r = await checkSelect(sql, TABLES);
  if (!r.ok) throw new Error(r.reason);
  return r.sql;
};
const rejected = async (sql: string) => {
  const r = await checkSelect(sql, TABLES);
  expect(r.ok, `should reject: ${sql}`).toBe(false);
  return r.ok ? "" : r.reason;
};

describe("checkSelect accepts ordinary reads", () => {
  it("joins, CTEs, aggregates, schema-qualified names", async () => {
    await ok("SELECT no, sales_blocked FROM item WHERE no = '1925-W'");
    await ok("SELECT h.no, sum(l.quantity) FROM bc.sales_header h JOIN bc.sales_line l ON l.document_no = h.no GROUP BY h.no");
    await ok("WITH open AS (SELECT * FROM sales_header WHERE status = 'Open') SELECT count(*) FROM open");
    await ok("SELECT lower(name), coalesce(city, '') FROM customer");
    await ok("SELECT no, extract(year FROM order_date), date_trunc('month', order_date), count(*) OVER () FROM sales_header");
  });

  it("returns the statement without trailing semicolon or comment", async () => {
    expect(await ok("SELECT 1 FROM item;  -- done")).toBe("SELECT 1 FROM item");
  });
});

describe("checkSelect rejects", () => {
  it("the COMMIT injection that broke the reference Postgres MCP server", async () => {
    expect(await rejected("COMMIT; DROP SCHEMA bc CASCADE;")).toMatch(/one statement/);
    expect(await rejected("SELECT 1 FROM item; COMMIT; DELETE FROM item")).toMatch(/one statement/);
  });

  it("writes hidden in CTEs, SELECT INTO and row locks", async () => {
    expect(await rejected("WITH d AS (DELETE FROM item RETURNING *) SELECT * FROM d")).toMatch(/DELETE/);
    expect(await rejected("WITH u AS (UPDATE customer SET blocked = '' RETURNING no) SELECT * FROM u")).toMatch(/UPDATE/);
    expect(await rejected("SELECT * INTO stolen FROM customer")).toMatch(/SELECT INTO/);
    expect(await rejected("SELECT * FROM item FOR UPDATE")).toMatch(/FOR UPDATE/);
  });

  it("other statement types", async () => {
    expect(await rejected("UPDATE item SET blocked = true")).toMatch(/only SELECT/);
    expect(await rejected("SET default_transaction_read_only = off")).toMatch(/only SELECT/);
    expect(await rejected("COPY item TO '/tmp/x'")).toMatch(/only SELECT/);
  });

  it("dangerous functions", async () => {
    expect(await rejected("SELECT pg_sleep(10)")).toMatch(/pg_sleep/);
    expect(await rejected("SELECT pg_read_file('/etc/passwd')")).toMatch(/pg_read_file/);
    expect(await rejected("SELECT set_config('statement_timeout', '0', false)")).toMatch(/set_config/);
  });

  it("any function not on the allowlist, including those that read a table or run SQL given as text", async () => {
    expect(await rejected("SELECT * FROM ts_stat('SELECT tsv FROM public.chunks')")).toMatch(/ts_stat/);
    expect(await rejected("SELECT table_to_xml('public.chunks', false, false, '')")).toMatch(/table_to_xml/);
    expect(await rejected("SELECT cursor_to_xml('c', 1, false, false, '')")).toMatch(/cursor_to_xml/);
    expect(await rejected("SELECT database_to_xml(false, false, '')")).toMatch(/database_to_xml/);
    expect(await rejected("SELECT public.lower(name) FROM customer")).toMatch(/public\.lower/);
  });

  it("a CTE that shadows a catalog table", async () => {
    expect(await rejected("WITH pg_roles AS (SELECT * FROM pg_roles) SELECT * FROM pg_roles")).toMatch(/pg_roles/);
    expect(await rejected("WITH pg_settings AS (SELECT 1 AS x) SELECT * FROM pg_settings")).toMatch(/CTE name/);
  });

  it("tables outside the bc allowlist, including catalogs and the search index", async () => {
    expect(await rejected("SELECT * FROM pg_roles")).toMatch(/pg_roles/);
    expect(await rejected("SELECT * FROM information_schema.tables")).toMatch(/information_schema/);
    expect(await rejected("SELECT * FROM public.chunks")).toMatch(/chunks/);
    expect(await rejected("SELECT * FROM item WHERE no IN (SELECT rolname FROM pg_authid)")).toMatch(/pg_authid/);
  });

  it("syntax errors, with the parser's message", async () => {
    expect(await rejected("SELEC * FROM item")).toMatch(/syntax/i);
  });
});
