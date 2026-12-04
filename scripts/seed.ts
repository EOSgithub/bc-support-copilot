// Loads db/seed.sql (schema "bc" + read-only role). Usage: npm run db:seed
import { readFileSync } from "node:fs";
import pg from "pg";

const client = new pg.Client({ connectionString: process.env.DATABASE_URL ?? "postgres://copilot:copilot-dev@127.0.0.1:5432/copilot" });
await client.connect();
try {
  await client.query(readFileSync("db/seed.sql", "utf8"));
  const { rows } = await client.query(
    `SELECT table_name, (xpath('/row/n/text()', query_to_xml(format('SELECT count(*) AS n FROM bc.%I', table_name), false, true, '')))[1]::text AS n
     FROM information_schema.tables WHERE table_schema = 'bc' ORDER BY 1`,
  );
  console.log(rows.map((r) => `${r.table_name} ${r.n}`).join(", "));
} finally {
  await client.end();
}
