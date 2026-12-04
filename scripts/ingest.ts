// Rebuilds the search index: docs subset + KB articles + helpdesk notes -> chunks table.
// Usage: npm run ingest   (needs `docker compose up -d` and Ollama with bge-m3)
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import pg from "pg";
import pgvector from "pgvector/pg";
import { docRows, kbRows, helpdeskRows, embeddingText, type ChunkRow } from "../src/ingest/sources.js";
import { embedAll, EMBED_MODEL } from "../src/llm/embed.js";

const DATABASE_URL = process.env.DATABASE_URL ?? "postgres://copilot:copilot-dev@127.0.0.1:5432/copilot";

const subset = JSON.parse(readFileSync("data/subset.json", "utf8"));
const rows: ChunkRow[] = [...docRows(subset), ...kbRows(), ...helpdeskRows()];
const texts = rows.map(embeddingText);

// The version changes whenever the indexed text or the embedding model changes.
const version = createHash("sha256")
  .update(EMBED_MODEL)
  .update(texts.join("\u0000"))
  .digest("hex")
  .slice(0, 12);

console.log(`${rows.length} chunks (docs ${rows.filter((r) => r.source === "docs").length}, kb ${rows.filter((r) => r.source === "kb").length}, helpdesk ${rows.filter((r) => r.source === "helpdesk").length})`);
const t0 = Date.now();
const vectors = await embedAll(texts, 32, (n) => process.stdout.write(`\rembedding ${n}/${texts.length}`));
console.log(`\nembeddings: ${((Date.now() - t0) / 1000).toFixed(1)} s`);

const client = new pg.Client({ connectionString: DATABASE_URL });
await client.connect();
try {
  await client.query("BEGIN");
  await client.query(readFileSync("db/schema.sql", "utf8"));
  await pgvector.registerTypes(client);
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i]!;
    await client.query(
      `INSERT INTO chunks (id, source, doc_id, chunk_no, title, heading, url, content, lang, status, updated_at, superseded_by, meta, embedding)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
      [r.id, r.source, r.docId, r.chunkNo, r.title, r.heading, r.url, r.content, r.lang, r.status, r.updatedAt, r.supersededBy, r.meta, pgvector.toSql(vectors[i]!)],
    );
  }
  const meta = { index_version: version, embed_model: EMBED_MODEL, chunks: String(rows.length), built_at: new Date().toISOString() };
  for (const [k, v] of Object.entries(meta)) {
    await client.query("INSERT INTO index_meta (key, value) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value", [k, v]);
  }
  await client.query("COMMIT");
  console.log(`index_version ${version}`);
} catch (e) {
  await client.query("ROLLBACK");
  throw e;
} finally {
  await client.end();
}
