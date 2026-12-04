// Hybrid search over the chunks table: pgvector cosine + Postgres full-text, fused with RRF.
import type pg from "pg";
import pgvector from "pgvector/pg";
import { embed } from "../llm/embed.js";
import type { Source } from "../ingest/sources.js";

export interface Hit {
  id: string;
  source: Source;
  docId: string;
  title: string;
  heading: string;
  url: string | null;
  content: string;
  lang: string;
  status: string | null;
  updatedAt: string | null;
  /** Set when this entry was put in place of a superseded one (e.g. KB-0031 replacing KB-0007). */
  replaces?: string[];
  score: number;
}

/**
 * vector: pgvector only, one ranking over all sources.
 * fts:    Postgres full-text only.
 * hybrid: vector + full-text fused with RRF, one ranking.
 * quota:  separate rankings for docs and company sources (kb + helpdesk), then a fixed share of each.
 *         Vector only unless ftsWeight > 0. Default: best on the dev split (see NOTES.md).
 */
export type Mode = "vector" | "fts" | "hybrid" | "quota";

export interface SearchOptions {
  sources?: Source[];
  k?: number;
  mode?: Mode;
  /** For mode "quota": how many hits from the docs and from the company sources (kb + helpdesk). */
  quota?: { docs: number; company: number };
  /** Candidates taken from each retriever before fusion. */
  candidates?: number;
  /** Max hits per document (docs pages have many chunks; without a cap one page fills the list). */
  perDoc?: number;
  /** ts_rank_cd normalization flags: 0 = none, 1 = divide by 1 + log(length), 32 = rank / (rank + 1). */
  ftsNorm?: number;
  /** Weight of the full-text list in RRF (vector list weighs 1). Default 1 in hybrid mode, 0 in quota mode. */
  ftsWeight?: number;
}

const RRF_K = 60;
const ALL: Source[] = ["docs", "kb", "helpdesk"];

const COLUMNS = `id, source, doc_id AS "docId", title, heading, url, content, lang, status,
  to_char(updated_at, 'YYYY-MM-DD') AS "updatedAt", superseded_by AS "supersededBy"`;

type Row = Omit<Hit, "score" | "replaces"> & { supersededBy: string | null };

async function vectorSearch(db: pg.ClientBase, qvec: number[], sources: Source[], n: number): Promise<Row[]> {
  const { rows } = await db.query(
    `SELECT ${COLUMNS} FROM chunks WHERE source = ANY($2) ORDER BY embedding <=> $1 LIMIT $3`,
    [pgvector.toSql(qvec), sources, n],
  );
  return rows;
}

// Tickets are natural language, so terms are OR-ed: AND would match almost nothing.
// The query is parsed with each row's own config (english, italian, simple) so stemming matches the row.
async function ftsSearch(db: pg.ClientBase, query: string, sources: Source[], n: number, norm: number): Promise<Row[]> {
  const { rows } = await db.query(
    `WITH q AS (
       SELECT c.id, ts_rank_cd(c.tsv, tq, $4) AS rank
       FROM chunks c,
            LATERAL (SELECT replace(plainto_tsquery(
                CASE c.lang WHEN 'en' THEN 'english'::regconfig WHEN 'it' THEN 'italian'::regconfig ELSE 'simple'::regconfig END,
                $1)::text, '&', '|') AS t) s,
            LATERAL (SELECT CASE WHEN s.t = '' THEN NULL ELSE s.t::tsquery END AS tq) x
       WHERE c.source = ANY($2) AND tq IS NOT NULL AND c.tsv @@ tq
       ORDER BY rank DESC LIMIT $3)
     SELECT ${COLUMNS} FROM chunks JOIN q USING (id) ORDER BY q.rank DESC`,
    [query, sources, n, norm],
  );
  return rows;
}

export function capPerDoc<T extends { source: string; docId: string }>(hits: T[], max: number): T[] {
  const count = new Map<string, number>();
  return hits.filter((h) => {
    const key = `${h.source}:${h.docId}`;
    const c = (count.get(key) ?? 0) + 1;
    count.set(key, c);
    return c <= max;
  });
}

export function rrf(lists: Row[][], weights: number[] = []): (Row & { score: number })[] {
  const acc = new Map<string, Row & { score: number }>();
  for (const [li, list] of lists.entries()) {
    const w = weights[li] ?? 1;
    list.forEach((r, rank) => {
      const prev = acc.get(r.id);
      const s = w / (RRF_K + rank + 1);
      if (prev) prev.score += s;
      else acc.set(r.id, { ...r, score: s });
    });
  }
  return [...acc.values()].sort((a, b) => b.score - a.score);
}

/**
 * Deterministic rule: an entry with superseded_by is replaced by its successor at the same rank.
 * If the successor is already in the list, the superseded entry is just dropped.
 */
export async function applySuperseded(db: pg.ClientBase, hits: (Row & { score: number })[]): Promise<Hit[]> {
  const wanted = [...new Set(hits.filter((h) => h.supersededBy).map((h) => h.supersededBy!))];
  const succ = new Map<string, Row>();
  if (wanted.length) {
    const { rows } = await db.query(`SELECT ${COLUMNS} FROM chunks WHERE doc_id = ANY($1) AND chunk_no = 0`, [wanted]);
    for (const r of rows as Row[]) succ.set(r.docId, r);
  }
  const out: Hit[] = [];
  const seen = new Map<string, Hit>();
  for (const h of hits) {
    const target = h.supersededBy ? succ.get(h.supersededBy) : undefined;
    const row = target ?? h;
    const existing = seen.get(row.id);
    if (existing) {
      if (target) existing.replaces = [...(existing.replaces ?? []), h.docId];
      continue;
    }
    const { supersededBy: _s, ...rest } = row;
    const hit: Hit = { ...rest, score: h.score, ...(target ? { replaces: [h.docId] } : {}) };
    seen.set(row.id, hit);
    out.push(hit);
  }
  return out;
}

export async function search(db: pg.ClientBase, query: string, opts: SearchOptions = {}): Promise<Hit[]> {
  const sources = opts.sources?.length ? opts.sources : ALL;
  const k = opts.k ?? 7;
  const mode = opts.mode ?? "quota";
  const n = opts.candidates ?? 40;
  const ftsWeight = opts.ftsWeight ?? (mode === "hybrid" ? 1 : 0);

  const needVec = mode !== "fts";
  const needFts = mode === "fts" || ((mode === "hybrid" || mode === "quota") && ftsWeight > 0);
  const [qvec] = needVec ? await embed([query]) : [[]];

  const run = async (src: Source[]) => {
    const lists: Row[][] = [];
    const weights: number[] = [];
    if (needVec) { lists.push(await vectorSearch(db, qvec!, src, n)); weights.push(1); }
    if (needFts) { lists.push(await ftsSearch(db, query, src, n, opts.ftsNorm ?? 1)); weights.push(mode === "fts" ? 1 : ftsWeight); }
    return capPerDoc(await applySuperseded(db, rrf(lists, weights)), opts.perDoc ?? 1);
  };

  if (mode !== "quota") return (await run(sources)).slice(0, k);

  const q = opts.quota ?? { docs: 4, company: 3 };
  const docSrc = sources.filter((s) => s === "docs");
  const compSrc = sources.filter((s) => s !== "docs");
  // With one group filtered out, the other gets all k slots.
  if (!docSrc.length || !compSrc.length) return (await run(sources)).slice(0, k);
  const docs = (await run(docSrc)).slice(0, q.docs);
  const comp = (await run(compSrc)).slice(0, q.company);
  // Interleave by score so the agent still sees the strongest hits first.
  return [...docs, ...comp].sort((a, b) => b.score - a.score);
}
