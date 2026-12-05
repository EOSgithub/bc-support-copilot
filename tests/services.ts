// Which outside services the integration tests can use. Locally a missing service skips its tests;
// with REQUIRE_DB=1 (set in CI) a missing database is an error, so a broken setup can't pass as green.
import pg from "pg";

async function canQuery(url: string, sql = "SELECT 1"): Promise<unknown[] | null> {
  const c = new pg.Client({ connectionString: url });
  try {
    await c.connect();
    return (await c.query(sql)).rows;
  } catch {
    return null;
  } finally {
    await c.end().catch(() => {});
  }
}

export async function dbReachable(url: string): Promise<boolean> {
  const up = (await canQuery(url)) !== null;
  if (!up && process.env.REQUIRE_DB === "1") throw new Error(`REQUIRE_DB=1 but the database is not reachable (${new URL(url).host})`);
  return up;
}

/** The search index is built by `npm run ingest` (needs Ollama and the fetched docs); CI has only the empty table. */
export async function indexBuilt(docsUrl: string): Promise<boolean> {
  const rows = await canQuery(docsUrl, "SELECT count(*)::int AS n FROM public.chunks");
  return ((rows?.[0] as { n?: number } | undefined)?.n ?? 0) > 0;
}
