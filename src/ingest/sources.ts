// Builds index rows from the three sources: public docs, company KB articles, helpdesk closure notes.
import { readFileSync, readdirSync } from "node:fs";
import { join, basename } from "node:path";
import matter from "gray-matter";
import { cleanMarkdown, expandIncludes, splitSections, chunkSections } from "./markdown.js";

export type Source = "docs" | "kb" | "helpdesk";

export interface ChunkRow {
  id: string;
  source: Source;
  docId: string;
  chunkNo: number;
  title: string;
  heading: string;
  url: string | null;
  content: string;
  lang: "en" | "it" | "mixed";
  status: string | null;
  updatedAt: string | null;
  supersededBy: string | null;
  meta: Record<string, unknown>;
}

const DOCS_ROOT = "data/bc-docs/business-central";

const isoDate = (v: unknown): string | null => {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v)) return v.slice(0, 10);
  // Docs use ms.date as MM/DD/YYYY.
  const m = typeof v === "string" ? /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(v) : null;
  return m ? `${m[3]}-${m[1]}-${m[2]}` : null;
};

export function docRows(subset: { path: string; title: string; url: string }[], root = DOCS_ROOT): ChunkRow[] {
  return subset.flatMap((d) => {
    const file = basename(d.path);
    const { data, content } = matter(readFileSync(join(root, file), "utf8"));
    const clean = cleanMarkdown(expandIncludes(content, root));
    const docId = file.replace(/\.md$/, "");
    return chunkSections(splitSections(clean)).map((c, i): ChunkRow => ({
      id: `docs:${docId}#${i}`,
      source: "docs",
      docId,
      chunkNo: i,
      title: d.title,
      heading: c.heading,
      url: d.url,
      content: c.text,
      lang: "en",
      status: "published",
      updatedAt: isoDate(data["ms.date"]),
      supersededBy: null,
      meta: {
        description: data.description ?? null,
        keywords: data["ms.search.keywords"] ?? null,
      },
    }));
  });
}

/** KB articles are short: one chunk each, front matter kept as filterable metadata. */
export function kbRows(dir = "kb/articles"): ChunkRow[] {
  return readdirSync(dir)
    .filter((f) => /^KB-\d+\.md$/.test(f))
    .sort()
    .map((f) => {
      const { data, content } = matter(readFileSync(join(dir, f), "utf8"));
      const id = String(data.id);
      return {
        id: `kb:${id}`,
        source: "kb",
        docId: id,
        chunkNo: 0,
        title: String(data.title),
        heading: "",
        url: null,
        content: content.replace(/\r\n/g, "\n").replace(/^# .*\n+/, "").trim(),
        lang: data.lang === "it" ? "it" : "en",
        status: String(data.status ?? "published"),
        updatedAt: isoDate(data.updated) ?? isoDate(data.created),
        supersededBy: data.superseded_by ? String(data.superseded_by) : null,
        meta: {
          created: isoDate(data.created),
          author: data.author ?? null,
          bc_version: data.bc_version ?? null,
          tags: data.tags ?? [],
        },
      };
    });
}

interface HelpdeskNote {
  ticket_no: string;
  closed_at: string;
  category: string;
  resolution_note: string;
}

/** Helpdesk notes mix English and Italian in one line, so they are indexed as "mixed". */
export function helpdeskRows(file = "kb/helpdesk-export.jsonl"): ChunkRow[] {
  return readFileSync(file, "utf8")
    .split(/\r?\n/)
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l) as HelpdeskNote)
    .map((n) => ({
      id: `helpdesk:${n.ticket_no}`,
      source: "helpdesk",
      docId: n.ticket_no,
      chunkNo: 0,
      title: `${n.ticket_no} (${n.category})`,
      heading: "",
      url: null,
      content: n.resolution_note,
      lang: "mixed",
      status: "closed",
      updatedAt: isoDate(n.closed_at),
      supersededBy: null,
      meta: { category: n.category },
    }));
}

/** Text given to the embedding model: title and heading path give the chunk its context. */
export function embeddingText(r: ChunkRow): string {
  const head = [r.title, r.heading].filter(Boolean).join(" > ");
  return `${head}\n\n${r.content}`;
}
