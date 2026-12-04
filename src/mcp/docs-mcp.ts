// Knowledge access for docs-mcp: search over all sources and full-document fetch.
import pg from "pg";
import { search, type Hit } from "../search/search.js";
import type { Source } from "../ingest/sources.js";

const MAX_DOC_CHARS = 24_000;
// Own role: SELECT on the search index only, no access to the company data in schema bc.
export const DATABASE_URL_DOCS = process.env.DATABASE_URL_DOCS ?? "postgres://copilot_docs:copilot-docs-dev@127.0.0.1:5432/copilot";

export class Knowledge {
  private pool = new pg.Pool({ connectionString: DATABASE_URL_DOCS, max: 4 });

  async close() {
    await this.pool.end();
  }

  private async withClient<T>(fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
    const c = await this.pool.connect();
    try {
      return await fn(c);
    } finally {
      c.release();
    }
  }

  async searchDocs(query: string, sources?: Source[], k?: number) {
    const hits = await this.withClient((c) => search(c, query, { sources, k }));
    return hits.map((h: Hit) => ({
      doc_id: h.docId,
      source: h.source,
      title: h.title,
      section: h.heading || undefined,
      url: h.url ?? undefined,
      status: h.status ?? undefined,
      updated_at: h.updatedAt ?? undefined,
      lang: h.lang,
      replaces: h.replaces,
      content: h.content,
    }));
  }

  /** Whole page (docs) or entry (kb, helpdesk) with its metadata. */
  async getDoc(docId: string) {
    return this.withClient(async (c) => {
      const { rows } = await c.query(
        `SELECT source, title, heading, url, content, status, to_char(updated_at, 'YYYY-MM-DD') AS updated_at, superseded_by, meta
         FROM chunks WHERE doc_id = $1 ORDER BY chunk_no`,
        [docId],
      );
      if (!rows.length) return { error: `no document "${docId}"; use the doc_id returned by search_docs` };
      const first = rows[0];
      let content = rows.map((r) => r.content).join("\n\n");
      const truncated = content.length > MAX_DOC_CHARS;
      if (truncated) content = content.slice(0, MAX_DOC_CHARS);
      return {
        doc_id: docId,
        source: first.source,
        title: first.title,
        url: first.url ?? undefined,
        status: first.status ?? undefined,
        updated_at: first.updated_at ?? undefined,
        superseded_by: first.superseded_by ?? undefined,
        ...(first.source === "docs" ? {} : { meta: first.meta }),
        content,
        ...(truncated ? { truncated: true } : {}),
      };
    });
  }
}
