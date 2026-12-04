// Turns a Business Central docs page into clean text and splits it into heading-aware chunks.
// Pure functions except expandIncludes, which reads include files from disk.
import { readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import matter from "gray-matter";

const INCLUDE_RE = /\[!INCLUDE\s*\[([^\]]*)\]\(([^)]+)\)\s*\]/gi;
// Includes that carry no support content: marketing banners and search hints.
const DROP_INCLUDES = new Set(["footer-include", "footer-banner"]);

/** Replaces `[!INCLUDE [name](path)]` with the included file's body, recursively. */
export function expandIncludes(text: string, fromDir: string, depth = 0): string {
  if (depth > 3) return text;
  return text.replace(INCLUDE_RE, (_m, name: string, rel: string) => {
    if (DROP_INCLUDES.has(name.trim())) return "";
    const p = join(fromDir, rel);
    if (!existsSync(p)) return "";
    const inc = matter(readFileSync(p, "utf8")).content.trim();
    return expandIncludes(inc, dirname(p), depth + 1);
  });
}

const DROP_SECTIONS = /^(related information|see also|next steps)$/i;

/** Removes markup that adds tokens but no meaning. Runs after include expansion. */
export function cleanMarkdown(md: string): string {
  let s = md.replace(/\r\n/g, "\n");
  s = s.replace(/<!--[\s\S]*?-->/g, "");
  s = s.replace(/:::image[\s\S]*?:::(\s*:::image-end:::)?/g, "");
  s = s.replace(/!\[[^\]]*\]\([^)]*\)/g, "");
  s = s.replace(/^>\s*\[!VIDEO[^\n]*\n?/gim, "");
  // Admonitions: "> [!NOTE]" becomes "> Note:" so the hint survives without the syntax.
  s = s.replace(/^>\s*\[!(NOTE|TIP|IMPORTANT|CAUTION|WARNING)\]\s*$/gim, (_m, k: string) => `> ${k[0]}${k.slice(1).toLowerCase()}:`);
  // Links keep their text; anchors and URLs are noise for retrieval.
  s = s.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1");
  s = s.replace(/<\/?kbd>/g, "");
  s = s.replace(/<br\s*\/?>/gi, " ");
  // Table separator rows: collapse the long dashes.
  s = s.replace(/^\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/gm, (row) => row.replace(/-{3,}/g, "---"));
  s = s.replace(/[ \t]+$/gm, "");
  s = dropSections(s);
  return s.replace(/\n{3,}/g, "\n\n").trim();
}

function dropSections(s: string): string {
  const out: string[] = [];
  let skipLevel = 0;
  for (const line of s.split("\n")) {
    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    if (h) {
      const level = h[1]!.length;
      if (skipLevel && level <= skipLevel) skipLevel = 0;
      if (!skipLevel && DROP_SECTIONS.test(h[2]!.trim())) {
        skipLevel = level;
        continue;
      }
    }
    if (!skipLevel) out.push(line);
  }
  return out.join("\n");
}

export interface Section {
  /** Heading path below the page title, e.g. ["Exchange rates", "Fixed rates"]. */
  path: string[];
  text: string;
}

/** Splits cleaned markdown on H2/H3 headings. The H1 is the page title and is not part of any path. */
export function splitSections(md: string): Section[] {
  const sections: Section[] = [];
  let path: string[] = [];
  let buf: string[] = [];
  const flush = () => {
    const text = buf.join("\n").trim();
    if (text) sections.push({ path, text });
    buf = [];
  };
  for (const line of md.split("\n")) {
    const h = /^(#{1,3})\s+(.*)$/.exec(line);
    if (!h) {
      buf.push(line);
      continue;
    }
    flush();
    const level = h[1]!.length;
    const title = h[2]!.trim();
    if (level === 1) path = [];
    else if (level === 2) path = [title];
    else path = [path[0] ?? "", title].filter(Boolean);
  }
  flush();
  return sections;
}

export const approxTokens = (s: string) => Math.ceil(s.length / 4);

export interface Chunk {
  heading: string;
  text: string;
}

/**
 * Packs sections into chunks of about `target` tokens, never above `max`.
 * Consecutive sections are merged while they fit; an oversized section is split on blank lines
 * (tables stay whole unless a single block is itself above `max`, then it is cut by lines).
 */
export function chunkSections(sections: Section[], target = 650, max = 900): Chunk[] {
  const chunks: Chunk[] = [];
  let cur: { heading: string; parts: string[]; tokens: number } | null = null;
  const push = () => {
    if (cur) chunks.push({ heading: cur.heading, text: cur.parts.join("\n\n") });
    cur = null;
  };
  for (const sec of sections) {
    const heading = sec.path.join(" > ");
    const label = sec.path.length ? `## ${sec.path[sec.path.length - 1]}\n` : "";
    for (const piece of splitToFit(sec.text, max - approxTokens(label))) {
      const part = label + piece;
      const t = approxTokens(part);
      if (cur && cur.tokens + t <= target) {
        cur.parts.push(part);
        cur.tokens += t;
      } else {
        push();
        cur = { heading, parts: [part], tokens: t };
      }
    }
  }
  push();
  return chunks;
}

function splitToFit(text: string, max: number): string[] {
  if (approxTokens(text) <= max) return [text];
  const out: string[] = [];
  let buf = "";
  const blocks = text.split(/\n{2,}/).flatMap((b) => (approxTokens(b) <= max ? [b] : cutLines(b, max)));
  for (const b of blocks) {
    const next = buf ? `${buf}\n\n${b}` : b;
    if (approxTokens(next) > max && buf) {
      out.push(buf);
      buf = b;
    } else buf = next;
  }
  if (buf) out.push(buf);
  return out;
}

function cutLines(block: string, max: number): string[] {
  const out: string[] = [];
  let buf = "";
  for (const line of block.split("\n")) {
    const next = buf ? `${buf}\n${line}` : line;
    if (approxTokens(next) > max && buf) {
      out.push(buf);
      buf = line;
    } else buf = next;
  }
  if (buf) out.push(buf);
  return out;
}
