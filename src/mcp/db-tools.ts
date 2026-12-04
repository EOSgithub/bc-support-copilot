// Read-only access to the synthetic BC database for the db-mcp server.
// Layers: copilot_db role (SELECT on schema bc only) -> READ ONLY transaction -> statement_timeout -> SQL guard -> enforced LIMIT.
import pg from "pg";
import { checkSelect } from "./sql-guard.js";

export const DATABASE_URL_DB = process.env.DATABASE_URL_DB ?? "postgres://copilot_db:copilot-db-dev@127.0.0.1:5432/copilot";
const MAX_ROWS = 200;

// Postgres `date` (OID 1082) stays a "YYYY-MM-DD" string. pg's default turns it into a local-midnight Date,
// which JSON prints in UTC: in Europe/Rome 2026-03-10 became "2026-03-09T23:00:00.000Z" (found in review).
pg.types.setTypeParser(1082, (v: string) => v);
const DEFAULT_ROWS = 50;

export interface TableInfo {
  name: string;
  description: string;
  rows: number;
}

export class BcDatabase {
  private pool: pg.Pool;
  private tables: Set<string> | null = null;

  constructor(connectionString = DATABASE_URL_DB) {
    this.pool = new pg.Pool({ connectionString, max: 4 });
  }

  async close() {
    await this.pool.end();
  }

  private async readOnly<T>(fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
    const c = await this.pool.connect();
    try {
      await c.query("BEGIN READ ONLY");
      await c.query("SET LOCAL statement_timeout = '3s'");
      await c.query("SET LOCAL search_path = bc");
      return await fn(c);
    } finally {
      await c.query("ROLLBACK").catch(() => {});
      c.release();
    }
  }

  async tableNames(): Promise<Set<string>> {
    this.tables ??= new Set(
      (await this.readOnly((c) => c.query("SELECT tablename FROM pg_catalog.pg_tables WHERE schemaname = 'bc'"))).rows.map((r) => r.tablename as string),
    );
    return this.tables;
  }

  async listTables(): Promise<TableInfo[]> {
    return this.readOnly(async (c) => {
      const { rows } = await c.query(`
        SELECT t.tablename AS name, coalesce(obj_description(format('bc.%I', t.tablename)::regclass, 'pg_class'), '') AS description,
               (xpath('/row/n/text()', query_to_xml(format('SELECT count(*) AS n FROM bc.%I', t.tablename), false, true, '')))[1]::text::int AS rows
        FROM pg_catalog.pg_tables t WHERE t.schemaname = 'bc' ORDER BY 1`);
      return rows;
    });
  }

  /**
   * Columns with type and comment (allowed values of option fields). No sample rows: on small tables they
   * contained the very record of the ticket, and the model reported them as a query it never ran.
   */
  async describeTable(table: string) {
    if (!(await this.tableNames()).has(table)) {
      return { error: `unknown table "${table}"`, tables: [...(await this.tableNames())].sort() };
    }
    return this.readOnly(async (c) => {
      const { rows: columns } = await c.query(
        `SELECT a.attname AS name, format_type(a.atttypid, a.atttypmod) AS type, NOT a.attnotnull AS nullable,
                coalesce(col_description(a.attrelid, a.attnum), '') AS description
         FROM pg_attribute a WHERE a.attrelid = format('bc.%I', $1::text)::regclass AND a.attnum > 0 AND NOT a.attisdropped
         ORDER BY a.attnum`,
        [table],
      );
      return { table, columns };
    });
  }

  async queryDb(sql: string, maxRows = DEFAULT_ROWS) {
    const limit = Math.min(Math.max(1, Math.floor(maxRows)), MAX_ROWS);
    const guard = await checkSelect(sql, await this.tableNames());
    if (!guard.ok) return { error: guard.reason };
    try {
      return await this.readOnly(async (c) => {
        // The newline keeps a trailing "-- comment" from swallowing the wrapper.
        const res = await c.query(`SELECT * FROM (\n${guard.sql}\n) AS q LIMIT $1`, [limit + 1]);
        return {
          columns: res.fields.map((f) => f.name),
          rows: res.rows.slice(0, limit),
          row_count: Math.min(res.rows.length, limit),
          truncated: res.rows.length > limit,
        };
      });
    } catch (e) {
      // Postgres errors go back to the model so it can fix its query.
      return { error: (e as Error).message };
    }
  }
}
