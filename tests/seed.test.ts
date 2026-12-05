// Integration test: the seeded "bc" schema must match each needs_db ticket's db_fixture,
// and the MCP role must not be able to write. Skipped when Postgres is not reachable (an error with REQUIRE_DB=1).
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { readFileSync } from "node:fs";
import pg from "pg";

import { DATABASE_URL_DB as RO_URL } from "../src/mcp/db-tools.js";
import { DATABASE_URL_DOCS } from "../src/mcp/docs-mcp.js";
import { dbReachable, indexBuilt } from "./services.js";
const up = await dbReachable(RO_URL);
const indexUp = up && await indexBuilt(DATABASE_URL_DOCS);
const db = new pg.Client({ connectionString: RO_URL });
if (up) await db.connect();

const one = async (sql: string, params: unknown[] = []) => (await db.query(sql, params)).rows[0];

describe.skipIf(!up)("seed matches ticket fixtures", () => {
  afterAll(() => db.end());

  it("every needs_db ticket has a check below", () => {
    const ids = readFileSync("evals/tickets.jsonl", "utf8").split(/\r?\n/).filter(Boolean)
      .map((l) => JSON.parse(l)).filter((t) => t.needs_db).map((t) => t.id).sort();
    expect(ids).toEqual(["T01", "T02", "T06", "T07", "T14", "T22", "T23", "T28", "T29", "T31", "T32"]);
  });

  it("T01: item 1925-W sales blocked, not blocked, with a quality comment", async () => {
    expect(await one("SELECT blocked, sales_blocked FROM bc.item WHERE no = '1925-W'")).toEqual({ blocked: false, sales_blocked: true });
    expect((await one("SELECT comment FROM bc.comment_line WHERE table_name = 'Item' AND no = '1925-W'")).comment).toMatch(/QUALITY/);
  });

  it("T02: customer 30000 blocked = Ship, with uninvoiced shipments", async () => {
    expect((await one("SELECT blocked FROM bc.customer WHERE no = '30000'")).blocked).toBe("Ship");
    expect(Number((await one("SELECT count(*) n FROM bc.sales_shipment_header WHERE sell_to_customer_no = '30000' AND NOT fully_invoiced")).n)).toBeGreaterThan(0);
  });

  it("T06: customer 20000 Complete, SO-1012 for 100 x 1896-S, 40 at MAIN", async () => {
    expect((await one("SELECT shipping_advice FROM bc.customer WHERE no = '20000'")).shipping_advice).toBe("Complete");
    expect(await one("SELECT h.sell_to_customer_no c, l.item_no i, l.quantity::int q FROM bc.sales_header h JOIN bc.sales_line l ON l.document_no = h.no WHERE h.no = 'SO-1012'"))
      .toEqual({ c: "20000", i: "1896-S", q: 100 });
    expect(Number((await one("SELECT quantity FROM bc.item_inventory WHERE item_no = '1896-S' AND location_code = 'MAIN'")).quantity)).toBe(40);
  });

  it("T07: WHITE requires shipment and pick; 25 x 1964-W there", async () => {
    expect(await one("SELECT require_shipment, require_pick FROM bc.location WHERE code = 'WHITE'")).toEqual({ require_shipment: true, require_pick: true });
    expect(Number((await one("SELECT quantity FROM bc.item_inventory WHERE item_no = '1964-W' AND location_code = 'WHITE'")).quantity)).toBe(25);
  });

  it("T14: vendor 40000 has an open invoice on hold DSP", async () => {
    expect(await one("SELECT document_type, open FROM bc.vendor_ledger_entry WHERE vendor_no = '40000' AND on_hold = 'DSP'")).toEqual({ document_type: "Invoice", open: true });
  });

  it("T22/T31: PL-50000 for customer 50000 is Draft", async () => {
    expect(await one("SELECT source_no, status FROM bc.price_list_header WHERE code = 'PL-50000'")).toEqual({ source_no: "50000", status: "Draft" });
  });

  it("T23: 1908-S reorder point 20, blank policy, inventory 8", async () => {
    expect(await one("SELECT reorder_point::int rp, reordering_policy p FROM bc.item WHERE no = '1908-S'")).toEqual({ rp: 20, p: "" });
    expect(Number((await one("SELECT sum(quantity) q FROM bc.item_inventory WHERE item_no = '1908-S'")).q)).toBe(8);
  });

  it("T28: 1906-S tracking code LOTALL", async () => {
    expect((await one("SELECT item_tracking_code FROM bc.item WHERE no = '1906-S'")).item_tracking_code).toBe("LOTALL");
  });

  it("T29: vendor 30000 not blocked, 2 open invoices", async () => {
    expect((await one("SELECT blocked FROM bc.vendor WHERE no = '30000'")).blocked).toBe("");
    expect(Number((await one("SELECT count(*) n FROM bc.vendor_ledger_entry WHERE vendor_no = '30000' AND open AND document_type = 'Invoice'")).n)).toBe(2);
  });

  it("T32: customer 10000 default AREA 30, which is blocked", async () => {
    expect(await one(`SELECT d.dimension_value_code v, dv.blocked FROM bc.default_dimension d
      JOIN bc.dimension_value dv ON dv.dimension_code = d.dimension_code AND dv.code = d.dimension_value_code
      WHERE d.table_name = 'Customer' AND d.no = '10000' AND d.dimension_code = 'AREA'`)).toEqual({ v: "30", blocked: true });
  });
});

describe.skipIf(!up)("read-only roles", () => {
  const ro = new pg.Client({ connectionString: RO_URL });
  beforeAll(() => ro.connect());
  afterAll(() => ro.end());

  it("cannot write even after turning read-only transactions off", async () => {
    await ro.query("SET default_transaction_read_only = off");
    await expect(ro.query("DELETE FROM bc.item")).rejects.toThrow(/permission denied/);
    await expect(ro.query("DROP TABLE bc.item")).rejects.toThrow(/must be owner|permission denied/);
  });

  it("db-mcp's role cannot read the search index", async () => {
    await expect(ro.query("SELECT 1 FROM public.chunks LIMIT 1")).rejects.toThrow(/permission denied/);
    await expect(ro.query("SELECT table_to_xml('public.index_meta', false, false, '')")).rejects.toThrow(/permission denied/);
  });

  it("docs-mcp's role reads the index but not the company data", async () => {
    const docs = new pg.Client({ connectionString: DATABASE_URL_DOCS });
    await docs.connect();
    try {
      const n = (await docs.query("SELECT count(*)::int AS n FROM public.chunks")).rows[0].n;
      if (indexUp) expect(n).toBeGreaterThan(0); // CI has the table but no index (no Ollama there)
      await expect(docs.query("SELECT 1 FROM bc.customer LIMIT 1")).rejects.toThrow(/permission denied/);
    } finally {
      await docs.end();
    }
  });
});
